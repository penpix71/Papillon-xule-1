import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AuditService } from '../../common/audit/audit.service';
import { Actor } from '../../common/decorators';
import { renderPdf, watermark } from '../../common/pdf';
import { Perm, requirePermission } from '../../common/permissions';
import { SchoolService } from '../school/school.service';
import { BillingService } from '../billing/billing.service';
import { Learner } from '../learners/learner.entities';
import { Assessment, Mark } from '../assessments/assessment.entities';
import { ReportCard, ReportLine } from './results.entities';
import { computeResults, rankPositions } from './calc';
import { ApproveDto, RemarkDto } from './dto';

// While the school is frozen, a report card shows that it exists, but not its marks or position.
// The card's remarks stay, because they are words, not results.
function holdCard<T extends ReportCard>(c: T) {
  return { ...c, lines: [], overallPercent: null, overallGrade: null, position: null, outOf: null, resultsHeld: true };
}

@Injectable()
export class ResultsService {
  constructor(
    @InjectRepository(ReportCard) private readonly cards: Repository<ReportCard>,
    @InjectRepository(Assessment) private readonly assessments: Repository<Assessment>,
    @InjectRepository(Mark) private readonly marks: Repository<Mark>,
    @InjectRepository(Learner) private readonly learners: Repository<Learner>,
    private readonly school: SchoolService,
    private readonly audit: AuditService,
    private readonly billing: BillingService,
  ) {}

  // Only runs when every assessment for the class and term is locked. Approved cards are never overwritten.
  async generate(actor: Actor, classId: string, termId: string) {
    requirePermission(actor, Perm.reports.generate);
    await this.school.getClass(actor.schoolId, classId);
    const assessments = await this.assessments.find({ where: { schoolId: actor.schoolId, classId, termId } });
    if (assessments.length === 0) throw new BadRequestException('No assessments for this class and term yet');
    const notLocked = assessments.filter((a) => a.status !== 'locked');
    if (notLocked.length) {
      throw new BadRequestException(`Lock these assessments first: ${notLocked.map((a) => a.title).join(', ')}`);
    }

    const pupils = await this.learners.find({ where: { schoolId: actor.schoolId, classId, status: 'active' } });
    const marks = await this.marks.find({
      where: { schoolId: actor.schoolId, assessmentId: In(assessments.map((a) => a.id)) },
    });
    const { gradeBands } = await this.school.getSchool(actor.schoolId);
    const areas = new Map((await this.school.listAreas(actor.schoolId)).map((a) => [a.id, a]));

    const calc = computeResults(
      assessments.map((a) => ({ id: a.id, learningAreaId: a.learningAreaId, weight: a.weight, maxScore: a.maxScore })),
      marks.map((m) => ({ assessmentId: m.assessmentId, learnerId: m.learnerId, score: m.score, absent: m.absent })),
      pupils.map((p) => p.id),
      gradeBands,
    );
    const positions = rankPositions(calc);

    let created = 0;
    let updated = 0;
    let skippedApproved = 0;
    await this.cards.manager.transaction(async (m) => {
      const repo = m.getRepository(ReportCard);
      for (const c of calc) {
        const existing = await repo.findOne({ where: { schoolId: actor.schoolId, learnerId: c.learnerId, termId } });
        if (existing?.status === 'approved') {
          skippedApproved += 1;
          continue;
        }
        const lines: ReportLine[] = c.lines.map((l) => {
          const area = areas.get(l.learningAreaId);
          return { learningAreaId: l.learningAreaId, code: area?.code ?? '', name: area?.name ?? '', percent: l.percent, grade: l.grade };
        });
        const data = {
          schoolId: actor.schoolId,
          learnerId: c.learnerId,
          classId,
          termId,
          status: 'draft' as const,
          lines,
          overallPercent: c.overallPercent,
          overallGrade: c.overallGrade,
          position: positions.get(c.learnerId) ?? pupils.length,
          outOf: pupils.length,
        };
        if (existing) {
          Object.assign(existing, data);
          await repo.save(existing);
          updated += 1;
        } else {
          await repo.save(repo.create(data));
          created += 1;
        }
      }
      await this.audit.record(
        actor,
        { action: 'generate', table: 'report_cards', recordId: classId, newValue: { termId, created, updated, skippedApproved } },
        m,
      );
    });
    return { created, updated, skippedApproved };
  }

  async list(actor: Actor, filter: { classId?: string; termId?: string }) {
    requirePermission(actor, Perm.reports.view);
    const cards = await this.cards.find({
      where: {
        schoolId: actor.schoolId,
        ...(filter.classId ? { classId: filter.classId } : {}),
        ...(filter.termId ? { termId: filter.termId } : {}),
      },
      order: { position: 'ASC' },
    });
    return (await this.billing.isFrozen(actor.schoolId)) ? cards.map(holdCard) : cards;
  }

  async getOne(actor: Actor, id: string) {
    requirePermission(actor, Perm.reports.view);
    const card = await this.findCard(actor.schoolId, id);
    const shown = (await this.billing.isFrozen(actor.schoolId)) ? holdCard(card) : card;
    const learner = await this.learners.findOne({ where: { id: card.learnerId, schoolId: actor.schoolId } });
    return { ...shown, learnerName: learner ? `${learner.firstName} ${learner.lastName}` : '', admissionNo: learner?.admissionNo ?? '' };
  }

  async remark(actor: Actor, id: string, dto: RemarkDto) {
    requirePermission(actor, Perm.reports.edit);
    const card = await this.findCard(actor.schoolId, id);
    if (card.status === 'approved') throw new ConflictException('An approved report card cannot change');
    const before = card.classTeacherRemark;
    card.classTeacherRemark = dto.classTeacherRemark ?? card.classTeacherRemark;
    const saved = await this.cards.save(card);
    await this.audit.record(actor, { action: 'update', table: 'report_cards', recordId: id, oldValue: { classTeacherRemark: before }, newValue: { classTeacherRemark: saved.classTeacherRemark } });
    return saved;
  }

  async approve(actor: Actor, id: string, dto: ApproveDto) {
    requirePermission(actor, Perm.reports.approve);
    const card = await this.findCard(actor.schoolId, id);
    if (card.status !== 'draft') throw new ConflictException('This report card is already approved');
    card.status = 'approved';
    card.headRemark = dto.headRemark ?? null;
    card.approvedByUserId = actor.userId;
    card.approvedAt = new Date();
    const saved = await this.cards.save(card);
    await this.audit.record(actor, { action: 'approve', table: 'report_cards', recordId: id, oldValue: { status: 'draft' }, newValue: { status: 'approved' } });
    return saved;
  }

  async pdf(actor: Actor, id: string): Promise<Buffer> {
    requirePermission(actor, Perm.reports.print);
    const card = await this.findCard(actor.schoolId, id);
    const learner = await this.learners.findOne({ where: { id: card.learnerId, schoolId: actor.schoolId } });
    const cls = await this.school.getClass(actor.schoolId, card.classId);
    const term = (await this.school.listTerms(actor.schoolId)).find((t) => t.id === card.termId);
    const school = await this.school.getSchool(actor.schoolId);
    const bands = school.gradeBands;
    await this.audit.record(actor, { action: 'read', table: 'report_cards', recordId: id, newValue: { print: true } });

    return renderPdf((doc) => {
      if (card.status !== 'approved') watermark(doc, 'DRAFT');
      doc.fontSize(16).font('Helvetica-Bold').text(school.name, { align: 'center' });
      doc.fontSize(10).font('Helvetica').text(`Report card: ${term?.name ?? ''}`, { align: 'center' });
      doc.moveDown();
      doc.fontSize(11).font('Helvetica-Bold').text(`${learner?.firstName ?? ''} ${learner?.lastName ?? ''}`);
      doc.font('Helvetica').fontSize(10).text(`Admission no: ${learner?.admissionNo ?? ''}    Class: ${cls.name}`);
      doc.moveDown();

      const top = doc.y;
      doc.font('Helvetica-Bold').text('Learning area', 50, top, { width: 260 });
      doc.text('Percent', 320, top, { width: 70, align: 'right' });
      doc.text('Grade', 400, top, { width: 60, align: 'right' });
      doc.moveDown(0.5);
      doc.font('Helvetica');
      for (const l of card.lines) {
        const y = doc.y;
        doc.text(`${l.name} (${l.code})`, 50, y, { width: 260 });
        doc.text(l.percent.toFixed(1), 320, y, { width: 70, align: 'right' });
        doc.text(l.grade, 400, y, { width: 60, align: 'right' });
        doc.moveDown(0.3);
      }
      doc.moveDown();
      doc.font('Helvetica-Bold').text(`Overall: ${card.overallPercent.toFixed(1)}%   Grade ${card.overallGrade}   Position ${card.position} of ${card.outOf}`);
      doc.moveDown();
      if (card.classTeacherRemark) doc.font('Helvetica').text(`Class teacher: ${card.classTeacherRemark}`);
      if (card.headRemark) doc.text(`Head teacher: ${card.headRemark}`);
      doc.moveDown();
      doc.fontSize(8).fillColor('#555').text(
        `Grade bands: ${bands.map((b) => `${b.min}+ ${b.grade} ${b.label}`).join('  |  ')}`,
      );
    });
  }

  private async findCard(schoolId: string, id: string): Promise<ReportCard> {
    const card = await this.cards.findOne({ where: { id, schoolId } });
    if (!card) throw new NotFoundException('Report card not found');
    return card;
  }
}
