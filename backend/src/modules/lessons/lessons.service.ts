import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AuditService } from '../../common/audit/audit.service';
import { Actor } from '../../common/decorators';
import { renderPdf, watermark } from '../../common/pdf';
import { Perm, requirePermission } from '../../common/permissions';
import { LearningArea, School, SchoolClass, Term } from '../school/school.entities';
import { User } from '../users/user.entities';
import { MessagingService } from '../messaging/messaging.service';
import { LessonPlan } from './lessons.entities';
import { CreatePlanDto, ExportQueryDto, PlanQueryDto, ReturnPlanDto, SharePlanDto, UpdatePlanDto } from './dto';

const STATUS_LABEL: Record<string, string> = {
  draft: 'Draft',
  submitted: 'Submitted, waiting for approval',
  approved: 'Approved',
  returned: 'Returned to the author',
};

@Injectable()
export class LessonsService {
  constructor(
    @InjectRepository(LessonPlan) private readonly plans: Repository<LessonPlan>,
    @InjectRepository(Term) private readonly terms: Repository<Term>,
    @InjectRepository(SchoolClass) private readonly classes: Repository<SchoolClass>,
    @InjectRepository(LearningArea) private readonly areas: Repository<LearningArea>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(School) private readonly schools: Repository<School>,
    private readonly audit: AuditService,
    private readonly messaging: MessagingService,
  ) {}

  async list(actor: Actor, q: PlanQueryDto) {
    requirePermission(actor, Perm.lessons.view);
    const rows = await this.plans.find({
      where: {
        schoolId: actor.schoolId,
        ...(q.termId ? { termId: q.termId } : {}),
        ...(q.classId ? { classId: q.classId } : {}),
        ...(q.teacherId ? { teacherId: q.teacherId } : {}),
        ...(q.learningAreaId ? { learningAreaId: q.learningAreaId } : {}),
        ...(q.status ? { status: q.status as LessonPlan['status'] } : {}),
        ...(q.week ? { week: q.week } : {}),
      },
      order: { date: 'DESC', createdAt: 'DESC' },
      take: 500,
    });
    return this.present(actor.schoolId, rows);
  }

  async getOne(actor: Actor, id: string) {
    requirePermission(actor, Perm.lessons.view);
    const row = await this.findPlan(actor.schoolId, id);
    return (await this.present(actor.schoolId, [row]))[0];
  }

  async create(actor: Actor, dto: CreatePlanDto) {
    requirePermission(actor, Perm.lessons.edit);
    await this.checkReferences(actor.schoolId, dto.termId, dto.classId, dto.learningAreaId, dto.date);
    const row = await this.plans.save(
      this.plans.create({
        schoolId: actor.schoolId,
        teacherId: actor.userId,
        termId: dto.termId,
        classId: dto.classId,
        learningAreaId: dto.learningAreaId,
        week: dto.week,
        date: dto.date,
        topic: dto.topic,
        objectives: dto.objectives ?? null,
        activities: dto.activities ?? null,
        resources: dto.resources ?? null,
        status: 'draft',
      }),
    );
    await this.audit.record(actor, { action: 'create', table: 'lesson_plans', recordId: row.id, newValue: { ...planSnapshot(row) } });
    return (await this.present(actor.schoolId, [row]))[0];
  }

  // Only the author changes a plan, and only while it is a draft.
  async update(actor: Actor, id: string, dto: UpdatePlanDto) {
    requirePermission(actor, Perm.lessons.edit);
    const row = await this.findPlan(actor.schoolId, id);
    this.requireAuthor(actor, row);
    this.requireStatus(row, ['draft'], 'Only a draft can be changed. A submitted plan waits for its decision, and a returned plan must be reopened first.');
    const next = {
      classId: dto.classId ?? row.classId,
      learningAreaId: dto.learningAreaId ?? row.learningAreaId,
      week: dto.week ?? row.week,
      date: dto.date ?? row.date,
    };
    await this.checkReferences(actor.schoolId, row.termId, next.classId, next.learningAreaId, next.date);
    const before = planSnapshot(row);
    Object.assign(row, {
      ...next,
      topic: dto.topic ?? row.topic,
      objectives: dto.objectives !== undefined ? dto.objectives : row.objectives,
      activities: dto.activities !== undefined ? dto.activities : row.activities,
      resources: dto.resources !== undefined ? dto.resources : row.resources,
    });
    const saved = await this.plans.save(row);
    await this.audit.record(actor, { action: 'update', table: 'lesson_plans', recordId: id, oldValue: before, newValue: planSnapshot(saved) });
    return (await this.present(actor.schoolId, [saved]))[0];
  }

  async remove(actor: Actor, id: string): Promise<{ id: string }> {
    requirePermission(actor, Perm.lessons.edit);
    const row = await this.findPlan(actor.schoolId, id);
    this.requireAuthor(actor, row);
    this.requireStatus(row, ['draft'], 'Only a draft can be deleted');
    await this.plans.delete({ id, schoolId: actor.schoolId });
    await this.audit.record(actor, { action: 'delete', table: 'lesson_plans', recordId: id, oldValue: planSnapshot(row) });
    return { id };
  }

  async submit(actor: Actor, id: string) {
    requirePermission(actor, Perm.lessons.edit);
    const row = await this.findPlan(actor.schoolId, id);
    this.requireAuthor(actor, row);
    this.requireStatus(row, ['draft'], 'Only a draft can be submitted');
    const before = { status: row.status };
    row.status = 'submitted';
    row.submittedAt = new Date();
    row.returnReason = null;
    const saved = await this.plans.save(row);
    await this.audit.record(actor, { action: 'submit', table: 'lesson_plans', recordId: id, oldValue: before, newValue: { status: 'submitted' } });
    return (await this.present(actor.schoolId, [saved]))[0];
  }

  // A returned plan goes back to draft, so its author can change it again.
  async reopen(actor: Actor, id: string) {
    requirePermission(actor, Perm.lessons.edit);
    const row = await this.findPlan(actor.schoolId, id);
    this.requireAuthor(actor, row);
    this.requireStatus(row, ['returned'], 'Only a returned plan can be reopened');
    row.status = 'draft';
    const saved = await this.plans.save(row);
    await this.audit.record(actor, { action: 'update', table: 'lesson_plans', recordId: id, oldValue: { status: 'returned' }, newValue: { status: 'draft' } });
    return (await this.present(actor.schoolId, [saved]))[0];
  }

  async approve(actor: Actor, id: string) {
    requirePermission(actor, Perm.lessons.approve);
    const row = await this.findPlan(actor.schoolId, id);
    this.refuseOwnDecision(actor, row);
    this.requireStatus(row, ['submitted'], 'Only a submitted plan can be approved');
    row.status = 'approved';
    row.decidedByUserId = actor.userId;
    row.decidedAt = new Date();
    const saved = await this.plans.save(row);
    await this.audit.record(actor, { action: 'approve', table: 'lesson_plans', recordId: id, oldValue: { status: 'submitted' }, newValue: { status: 'approved' } });
    return (await this.present(actor.schoolId, [saved]))[0];
  }

  // A reason is required, so the author knows what to fix.
  async returnPlan(actor: Actor, id: string, dto: ReturnPlanDto) {
    requirePermission(actor, Perm.lessons.approve);
    const row = await this.findPlan(actor.schoolId, id);
    this.refuseOwnDecision(actor, row);
    this.requireStatus(row, ['submitted'], 'Only a submitted plan can be returned');
    const reason = dto.reason.trim();
    if (reason.length < 3) throw new BadRequestException('Give the author a reason for returning the plan');
    row.status = 'returned';
    row.returnReason = reason;
    row.decidedByUserId = actor.userId;
    row.decidedAt = new Date();
    const saved = await this.plans.save(row);
    await this.audit.record(actor, { action: 'return', table: 'lesson_plans', recordId: id, oldValue: { status: 'submitted' }, newValue: { status: 'returned', reason } });
    return (await this.present(actor.schoolId, [saved]))[0];
  }

  async print(actor: Actor, id: string): Promise<Buffer> {
    requirePermission(actor, Perm.lessons.print);
    const row = await this.findPlan(actor.schoolId, id);
    const p = (await this.present(actor.schoolId, [row]))[0];
    const school = await this.schools.findOneOrFail({ where: { id: actor.schoolId } });
    await this.audit.record(actor, { action: 'read', table: 'lesson_plans', recordId: id, newValue: { print: true } });
    return renderPdf((doc) => {
      if (row.status !== 'approved') watermark(doc, 'DRAFT');
      doc.fontSize(14).font('Helvetica-Bold').text(school.name, { align: 'center' });
      doc.fontSize(11).font('Helvetica').text(`Lesson plan · ${p.termName} · Week ${p.week}`, { align: 'center' });
      doc.moveDown();
      doc.font('Helvetica-Bold').fontSize(11).text(`${p.subject} · ${p.className}`);
      doc.font('Helvetica').fontSize(10).text(`Teacher: ${p.teacherName}    Date: ${p.date}`);
      doc.text(`Status: ${STATUS_LABEL[row.status]}${p.decidedByName && row.status === 'approved' ? ` (by ${p.decidedByName})` : ''}`);
      doc.moveDown();
      doc.font('Helvetica-Bold').fontSize(12).text(`Topic: ${row.topic}`);
      doc.moveDown(0.5);
      section(doc, 'Objectives', row.objectives);
      section(doc, 'Activities', row.activities);
      section(doc, 'Resources', row.resources);
      if (row.returnReason) {
        doc.moveDown();
        doc.font('Helvetica-Bold').fontSize(10).fillColor('#b00020').text(`Returned because: ${row.returnReason}`).fillColor('#000000');
      }
    });
  }

  // Shares one plan with other roles through the existing share inbox.
  async share(actor: Actor, id: string, dto: SharePlanDto) {
    requirePermission(actor, Perm.lessons.share);
    const row = await this.findPlan(actor.schoolId, id);
    const p = (await this.present(actor.schoolId, [row]))[0];
    const body = [
      `${p.subject} · ${p.className} · Week ${p.week}, ${p.date} · ${p.teacherName}`,
      `Topic: ${row.topic}`,
      row.objectives ? `Objectives: ${row.objectives}` : '',
      row.activities ? `Activities: ${row.activities}` : '',
      row.resources ? `Resources: ${row.resources}` : '',
      `Status: ${STATUS_LABEL[row.status]}`,
    ]
      .filter(Boolean)
      .join('\n')
      .slice(0, 2000);
    return this.messaging.share(actor, { page: 'lessons', recordId: id, toRoles: dto.toRoles, title: dto.title, body });
  }

  async exportCsv(actor: Actor, q: ExportQueryDto): Promise<string> {
    requirePermission(actor, Perm.lessons.save);
    await this.findTerm(actor.schoolId, q.termId);
    const rows = await this.plans.find({
      where: { schoolId: actor.schoolId, termId: q.termId, ...(q.classId ? { classId: q.classId } : {}) },
      order: { week: 'ASC', date: 'ASC' },
    });
    const list = await this.present(actor.schoolId, rows);
    const esc = (v: unknown) => {
      const s = v === null || v === undefined ? '' : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const header = ['term', 'week', 'date', 'class', 'subject', 'teacher', 'topic', 'status'];
    const body = list.map((p) => [p.termName, p.week, p.date, p.className, p.subject, p.teacherName, p.topic, p.status].map(esc).join(','));
    await this.audit.record(actor, { action: 'generate', table: 'lesson_plans', recordId: q.termId, newValue: { save: 'csv', rows: rows.length, classId: q.classId ?? null } });
    return [header.join(','), ...body].join('\n');
  }

  // ---- internals ----

  private async findPlan(schoolId: string, id: string): Promise<LessonPlan> {
    const row = await this.plans.findOne({ where: { id, schoolId } });
    if (!row) throw new NotFoundException('Lesson plan not found');
    return row;
  }

  private async findTerm(schoolId: string, termId: string): Promise<Term> {
    const term = await this.terms.findOne({ where: { id: termId, schoolId } });
    if (!term) throw new BadRequestException('Term not found for this school');
    return term;
  }

  // The term, class and subject must belong to this school, and the lesson date must fall inside the term.
  private async checkReferences(schoolId: string, termId: string, classId: string, learningAreaId: string, date: string) {
    const term = await this.findTerm(schoolId, termId);
    if (date < term.startsOn || date > term.endsOn) throw new BadRequestException(`The lesson date must fall inside ${term.name}`);
    if (!(await this.classes.findOne({ where: { id: classId, schoolId } }))) throw new BadRequestException('Class not found for this school');
    if (!(await this.areas.findOne({ where: { id: learningAreaId, schoolId } }))) throw new BadRequestException('Subject not found for this school');
  }

  private requireAuthor(actor: Actor, row: LessonPlan) {
    if (row.teacherId !== actor.userId) throw new ForbiddenException('Only the author can change this lesson plan');
  }

  private refuseOwnDecision(actor: Actor, row: LessonPlan) {
    if (row.teacherId === actor.userId) throw new ForbiddenException('You cannot approve or return your own lesson plan');
  }

  private requireStatus(row: LessonPlan, allowed: LessonPlan['status'][], message: string) {
    if (!allowed.includes(row.status)) throw new ConflictException(message);
  }

  // Adds the names the page and the printed plan show.
  private async present(schoolId: string, rows: LessonPlan[]) {
    if (!rows.length) return [];
    const classIds = [...new Set(rows.map((r) => r.classId))];
    const areaIds = [...new Set(rows.map((r) => r.learningAreaId))];
    const termIds = [...new Set(rows.map((r) => r.termId))];
    const userIds = [...new Set(rows.flatMap((r) => [r.teacherId, ...(r.decidedByUserId ? [r.decidedByUserId] : [])]))];
    const [classes, areas, terms, users] = await Promise.all([
      this.classes.find({ where: { schoolId, id: In(classIds) } }),
      this.areas.find({ where: { schoolId, id: In(areaIds) } }),
      this.terms.find({ where: { schoolId, id: In(termIds) } }),
      this.users.find({ where: { schoolId, id: In(userIds) } }),
    ]);
    const cMap = new Map(classes.map((c) => [c.id, c.name]));
    const aMap = new Map(areas.map((a) => [a.id, a.name]));
    const tMap = new Map(terms.map((t) => [t.id, t.name]));
    const uMap = new Map(users.map((u) => [u.id, u.fullName]));
    return rows.map((r) => ({
      id: r.id,
      termId: r.termId,
      termName: tMap.get(r.termId) ?? '',
      classId: r.classId,
      className: cMap.get(r.classId) ?? '',
      learningAreaId: r.learningAreaId,
      subject: aMap.get(r.learningAreaId) ?? '',
      teacherId: r.teacherId,
      teacherName: uMap.get(r.teacherId) ?? '',
      week: r.week,
      date: r.date,
      topic: r.topic,
      objectives: r.objectives,
      activities: r.activities,
      resources: r.resources,
      status: r.status,
      submittedAt: r.submittedAt,
      decidedByUserId: r.decidedByUserId,
      decidedByName: r.decidedByUserId ? uMap.get(r.decidedByUserId) ?? '' : '',
      decidedAt: r.decidedAt,
      returnReason: r.returnReason,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }));
  }
}

function planSnapshot(r: LessonPlan) {
  return {
    termId: r.termId,
    classId: r.classId,
    learningAreaId: r.learningAreaId,
    week: r.week,
    date: r.date,
    topic: r.topic,
    objectives: r.objectives,
    activities: r.activities,
    resources: r.resources,
    status: r.status,
  };
}

function section(doc: PDFKit.PDFDocument, title: string, text: string | null) {
  if (!text) return;
  doc.font('Helvetica-Bold').fontSize(10).text(title);
  doc.font('Helvetica').fontSize(10).text(text);
  doc.moveDown(0.6);
}
