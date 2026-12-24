import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import { AuditService } from '../../common/audit/audit.service';
import { Actor } from '../../common/decorators';
import { renderPdf } from '../../common/pdf';
import { Perm, requirePermission } from '../../common/permissions';
import { Learner } from '../learners/learner.entities';
import { LearningArea, School, SchoolClass, Term } from '../school/school.entities';
import { User } from '../users/user.entities';
import { MessagingService } from '../messaging/messaging.service';
import { CbcComment, CbcRating, CbcScale, CbcStrand, CbcSubStrand, ScaleLabel } from './cbc.entities';
import { checkScale, DEFAULT_CBC_SCALE, isCbcLevel, labelFor, normaliseScale } from './cbc.rules';
import { CbcExportQueryDto, CommentDto, CreateStrandDto, CreateSubStrandDto, RatingsDto, ScaleDto, ShareReportDto, SheetQueryDto, UpdateStrandDto, UpdateSubStrandDto } from './dto';

// The scale can be changed only by the head teacher or the DOS, whatever else the role can do.
const SCALE_ROLES = ['head_teacher', 'dos'];

interface ReportData {
  school: string;
  learner: { id: string; name: string; admissionNo: string };
  cls: { id: string; name: string; level: string };
  classTeacher: string | null;
  term: { id: string; name: string };
  areas: { learningAreaId: string; name: string; strands: { name: string; subStrands: { name: string; rating: string | null; label: string | null }[] }[] }[];
  comment: string | null;
  commentAuthor: string | null;
  scale: ScaleLabel[];
}

@Injectable()
export class CbcService {
  constructor(
    @InjectRepository(CbcStrand) private readonly strands: Repository<CbcStrand>,
    @InjectRepository(CbcSubStrand) private readonly subStrands: Repository<CbcSubStrand>,
    @InjectRepository(CbcScale) private readonly scales: Repository<CbcScale>,
    @InjectRepository(CbcRating) private readonly ratings: Repository<CbcRating>,
    @InjectRepository(CbcComment) private readonly comments: Repository<CbcComment>,
    @InjectRepository(Term) private readonly terms: Repository<Term>,
    @InjectRepository(SchoolClass) private readonly classes: Repository<SchoolClass>,
    @InjectRepository(LearningArea) private readonly areas: Repository<LearningArea>,
    @InjectRepository(Learner) private readonly learners: Repository<Learner>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(School) private readonly schools: Repository<School>,
    private readonly audit: AuditService,
    private readonly messaging: MessagingService,
  ) {}

  // ---- scale ----

  async getScale(actor: Actor) {
    requirePermission(actor, Perm.cbc.view);
    return this.currentScale(actor.schoolId);
  }

  async setScale(actor: Actor, dto: ScaleDto) {
    requirePermission(actor, Perm.cbc.edit);
    if (!actor.roles.some((r) => SCALE_ROLES.includes(r))) {
      throw new ForbiddenException('Only the head teacher or the DOS can change the rating scale');
    }
    const labels = normaliseScale(dto.labels);
    const problem = checkScale(labels);
    if (problem) throw new BadRequestException(problem);
    const codes = new Set(labels.map((l) => l.code));
    // Removing a label that is already in use would leave ratings with no label on the report.
    const used = await this.ratings
      .createQueryBuilder('r')
      .select('DISTINCT r.rating', 'rating')
      .where('r.school_id = :schoolId', { schoolId: actor.schoolId })
      .getRawMany<{ rating: string }>();
    const inUse = used.map((r) => r.rating).filter((c) => !codes.has(c));
    if (inUse.length) throw new ConflictException(`These labels are in use and cannot be removed: ${inUse.join(', ')}`);

    return this.scales.manager.transaction(async (m) => {
      const repo = m.getRepository(CbcScale);
      const existing = await repo.findOne({ where: { schoolId: actor.schoolId } });
      const before = existing ? existing.labels : DEFAULT_CBC_SCALE;
      const row = existing ?? repo.create({ schoolId: actor.schoolId });
      row.labels = labels;
      row.updatedByUserId = actor.userId;
      const saved = await repo.save(row);
      await this.audit.record(actor, { action: existing ? 'update' : 'create', table: 'cbc_scales', recordId: saved.id, oldValue: { labels: before }, newValue: { labels } }, m);
      return { labels: saved.labels, isDefault: false };
    });
  }

  // ---- strands ----

  async listStrands(actor: Actor, q: SheetQueryDto) {
    requirePermission(actor, Perm.cbc.view);
    await this.checkContext(actor.schoolId, q.classId, q.termId, q.learningAreaId);
    return this.strandsWithSubs(actor.schoolId, q.classId, q.termId, q.learningAreaId);
  }

  async createStrand(actor: Actor, dto: CreateStrandDto) {
    requirePermission(actor, Perm.cbc.edit);
    await this.checkContext(actor.schoolId, dto.classId, dto.termId, dto.learningAreaId);
    const name = dto.name.trim();
    const dup = await this.strands.findOne({ where: { schoolId: actor.schoolId, classId: dto.classId, termId: dto.termId, learningAreaId: dto.learningAreaId, name } });
    if (dup) throw new ConflictException(`A strand called "${name}" already exists for this class, term and subject`);
    const saved = await this.strands.save(
      this.strands.create({ schoolId: actor.schoolId, classId: dto.classId, termId: dto.termId, learningAreaId: dto.learningAreaId, name, ordinal: dto.ordinal ?? 0 }),
    );
    await this.audit.record(actor, { action: 'create', table: 'cbc_strands', recordId: saved.id, newValue: { classId: dto.classId, termId: dto.termId, learningAreaId: dto.learningAreaId, name } });
    return { ...saved, subStrands: [] };
  }

  async updateStrand(actor: Actor, id: string, dto: UpdateStrandDto) {
    requirePermission(actor, Perm.cbc.edit);
    const row = await this.findStrand(actor.schoolId, id);
    const name = dto.name?.trim() ?? row.name;
    if (name !== row.name) {
      const dup = await this.strands.findOne({ where: { schoolId: actor.schoolId, classId: row.classId, termId: row.termId, learningAreaId: row.learningAreaId, name } });
      if (dup) throw new ConflictException(`A strand called "${name}" already exists for this class, term and subject`);
    }
    const before = { name: row.name, ordinal: row.ordinal };
    row.name = name;
    if (dto.ordinal !== undefined) row.ordinal = dto.ordinal;
    const saved = await this.strands.save(row);
    await this.audit.record(actor, { action: 'update', table: 'cbc_strands', recordId: id, oldValue: before, newValue: { name: saved.name, ordinal: saved.ordinal } });
    return saved;
  }

  // Refused while any sub-strand has a rating. Otherwise the strand and its unrated sub-strands go together.
  async deleteStrand(actor: Actor, id: string): Promise<{ id: string }> {
    requirePermission(actor, Perm.cbc.edit);
    const row = await this.findStrand(actor.schoolId, id);
    return this.strands.manager.transaction(async (m) => {
      const subs = await m.getRepository(CbcSubStrand).find({ where: { schoolId: actor.schoolId, strandId: id } });
      await this.refuseIfRated(m, actor.schoolId, subs.map((s) => s.id), 'This strand has ratings. Remove them before deleting the strand.');
      if (subs.length) await m.getRepository(CbcSubStrand).delete({ schoolId: actor.schoolId, strandId: id });
      await m.getRepository(CbcStrand).delete({ id, schoolId: actor.schoolId });
      await this.audit.record(actor, { action: 'delete', table: 'cbc_strands', recordId: id, oldValue: { name: row.name, subStrands: subs.map((s) => s.name) } }, m);
      return { id };
    });
  }

  async addSubStrand(actor: Actor, strandId: string, dto: CreateSubStrandDto) {
    requirePermission(actor, Perm.cbc.edit);
    await this.findStrand(actor.schoolId, strandId);
    const name = dto.name.trim();
    const dup = await this.subStrands.findOne({ where: { schoolId: actor.schoolId, strandId, name } });
    if (dup) throw new ConflictException(`A sub-strand called "${name}" already exists in this strand`);
    const saved = await this.subStrands.save(this.subStrands.create({ schoolId: actor.schoolId, strandId, name, ordinal: dto.ordinal ?? 0 }));
    await this.audit.record(actor, { action: 'create', table: 'cbc_sub_strands', recordId: saved.id, newValue: { strandId, name } });
    return saved;
  }

  async updateSubStrand(actor: Actor, id: string, dto: UpdateSubStrandDto) {
    requirePermission(actor, Perm.cbc.edit);
    const row = await this.findSub(actor.schoolId, id);
    const name = dto.name?.trim() ?? row.name;
    if (name !== row.name) {
      const dup = await this.subStrands.findOne({ where: { schoolId: actor.schoolId, strandId: row.strandId, name } });
      if (dup) throw new ConflictException(`A sub-strand called "${name}" already exists in this strand`);
    }
    const before = { name: row.name, ordinal: row.ordinal };
    row.name = name;
    if (dto.ordinal !== undefined) row.ordinal = dto.ordinal;
    const saved = await this.subStrands.save(row);
    await this.audit.record(actor, { action: 'update', table: 'cbc_sub_strands', recordId: id, oldValue: before, newValue: { name: saved.name, ordinal: saved.ordinal } });
    return saved;
  }

  async deleteSubStrand(actor: Actor, id: string): Promise<{ id: string }> {
    requirePermission(actor, Perm.cbc.edit);
    const row = await this.findSub(actor.schoolId, id);
    return this.subStrands.manager.transaction(async (m) => {
      await this.refuseIfRated(m, actor.schoolId, [id], 'This sub-strand has ratings. Remove them before deleting it.');
      await m.getRepository(CbcSubStrand).delete({ id, schoolId: actor.schoolId });
      await this.audit.record(actor, { action: 'delete', table: 'cbc_sub_strands', recordId: id, oldValue: { name: row.name, strandId: row.strandId } }, m);
      return { id };
    });
  }

  // ---- ratings ----

  // The rating sheet for one class, subject and term: every active learner with their ratings and comment.
  async sheet(actor: Actor, q: SheetQueryDto) {
    requirePermission(actor, Perm.cbc.view);
    const { cls, term, area } = await this.checkContext(actor.schoolId, q.classId, q.termId, q.learningAreaId);
    const strands = await this.strandsWithSubs(actor.schoolId, q.classId, q.termId, q.learningAreaId);
    const subIds = strands.flatMap((s) => s.subStrands.map((x) => x.id));
    const pupils = await this.learners.find({ where: { schoolId: actor.schoolId, classId: q.classId, status: 'active' }, order: { lastName: 'ASC', firstName: 'ASC' } });
    const pupilIds = pupils.map((p) => p.id);
    const rated = pupilIds.length && subIds.length
      ? await this.ratings.find({ where: { schoolId: actor.schoolId, termId: q.termId, learnerId: In(pupilIds), subStrandId: In(subIds) } })
      : [];
    const comments = pupilIds.length ? await this.comments.find({ where: { schoolId: actor.schoolId, termId: q.termId, learnerId: In(pupilIds) } }) : [];
    const scale = await this.currentScale(actor.schoolId);
    // The sheet shows every learner's ratings and comments in the class, so each view is logged.
    await this.audit.record(actor, { action: 'read', table: 'cbc_ratings', recordId: q.classId, newValue: { sheet: true, termId: q.termId, learningAreaId: q.learningAreaId } });
    return {
      class: { id: cls.id, name: cls.name, level: cls.level },
      term: { id: term.id, name: term.name },
      learningArea: { id: area.id, name: area.name },
      scale,
      strands,
      learners: pupils.map((p) => ({
        id: p.id,
        name: `${p.lastName} ${p.firstName}`,
        admissionNo: p.admissionNo,
        ratings: Object.fromEntries(rated.filter((r) => r.learnerId === p.id).map((r) => [r.subStrandId, r.rating])),
        comment: comments.find((c) => c.learnerId === p.id)?.comment ?? null,
      })),
    };
  }

  // Saves a batch of ratings. Every rating is checked against its strand's class and term, and against the school's scale.
  async saveRatings(actor: Actor, dto: RatingsDto) {
    requirePermission(actor, Perm.cbc.edit);
    await this.findTerm(actor.schoolId, dto.termId);
    const keys = dto.entries.map((e) => `${e.learnerId}|${e.subStrandId}`);
    if (new Set(keys).size !== keys.length) throw new BadRequestException('A learner can have only one rating per sub-strand in a batch');
    const subIds = [...new Set(dto.entries.map((e) => e.subStrandId))];
    const subs = await this.subStrands.find({ where: { schoolId: actor.schoolId, id: In(subIds) } });
    if (subs.length !== subIds.length) throw new BadRequestException('A sub-strand was not found for this school');
    const strandIds = [...new Set(subs.map((s) => s.strandId))];
    const strands = await this.strands.find({ where: { schoolId: actor.schoolId, id: In(strandIds) } });
    const strandOf = new Map(strands.map((s) => [s.id, s]));
    const subStrandOf = new Map(subs.map((s) => [s.id, strandOf.get(s.strandId)!]));
    for (const sub of subs) {
      if (strandOf.get(sub.strandId)?.termId !== dto.termId) throw new BadRequestException(`The sub-strand "${sub.name}" belongs to another term`);
    }
    const learnerIds = [...new Set(dto.entries.map((e) => e.learnerId))];
    const pupils = await this.learners.find({ where: { schoolId: actor.schoolId, id: In(learnerIds) } });
    if (pupils.length !== learnerIds.length) throw new BadRequestException('A learner was not found for this school');
    const pupilOf = new Map(pupils.map((p) => [p.id, p]));
    for (const e of dto.entries) {
      const strand = subStrandOf.get(e.subStrandId)!;
      if (pupilOf.get(e.learnerId)!.classId !== strand.classId) {
        throw new BadRequestException(`${pupilOf.get(e.learnerId)!.firstName} is not in the class for this strand`);
      }
    }
    const scale = await this.currentScale(actor.schoolId);
    const allowed = new Set(scale.labels.map((l) => l.code));
    for (const e of dto.entries) {
      if (e.rating !== null && !allowed.has(e.rating)) throw new BadRequestException(`"${e.rating}" is not on the school's rating scale`);
    }

    return this.ratings.manager.transaction(async (m) => {
      const repo = m.getRepository(CbcRating);
      const existing = await repo.find({ where: { schoolId: actor.schoolId, termId: dto.termId, learnerId: In(learnerIds), subStrandId: In(subIds) } });
      const current = new Map(existing.map((r) => [`${r.learnerId}|${r.subStrandId}`, r]));
      const changes: { learnerId: string; subStrandId: string; from: string | null; to: string | null }[] = [];
      for (const e of dto.entries) {
        const key = `${e.learnerId}|${e.subStrandId}`;
        const row = current.get(key);
        const from = row?.rating ?? null;
        if (from === e.rating) continue;
        if (e.rating === null) {
          if (row) await repo.delete({ id: row.id, schoolId: actor.schoolId });
        } else if (row) {
          row.rating = e.rating;
          row.ratedByUserId = actor.userId;
          await repo.save(row);
        } else {
          await repo.save(repo.create({ schoolId: actor.schoolId, learnerId: e.learnerId, subStrandId: e.subStrandId, termId: dto.termId, rating: e.rating, ratedByUserId: actor.userId }));
        }
        changes.push({ learnerId: e.learnerId, subStrandId: e.subStrandId, from, to: e.rating });
      }
      if (changes.length) {
        await this.audit.record(actor, { action: 'update', table: 'cbc_ratings', recordId: dto.termId, oldValue: { changes: changes.map((c) => ({ learnerId: c.learnerId, subStrandId: c.subStrandId, rating: c.from })) }, newValue: { changes } }, m);
      }
      return { received: dto.entries.length, changed: changes.length };
    });
  }

  // The class teacher writes the term comment. The DOS and the head teacher can write it too.
  async saveComment(actor: Actor, dto: CommentDto) {
    requirePermission(actor, Perm.cbc.edit);
    await this.findTerm(actor.schoolId, dto.termId);
    const learner = await this.learners.findOne({ where: { id: dto.learnerId, schoolId: actor.schoolId } });
    if (!learner || !learner.classId) throw new BadRequestException('Learner not found for this school');
    const cls = await this.findCbcClass(actor.schoolId, learner.classId);
    const isClassTeacher = cls.classTeacherId === actor.userId;
    const isSenior = actor.roles.some((r) => SCALE_ROLES.includes(r));
    if (!isClassTeacher && !isSenior) throw new ForbiddenException('Only the class teacher, the DOS or the head teacher can write the term comment');
    const comment = dto.comment.trim();
    return this.comments.manager.transaction(async (m) => {
      const repo = m.getRepository(CbcComment);
      const existing = await repo.findOne({ where: { schoolId: actor.schoolId, learnerId: dto.learnerId, termId: dto.termId } });
      const before = existing ? { comment: existing.comment } : null;
      const row = existing ?? repo.create({ schoolId: actor.schoolId, learnerId: dto.learnerId, termId: dto.termId });
      row.classId = cls.id;
      row.comment = comment;
      row.authorUserId = actor.userId;
      row.authorName = actor.name;
      const saved = await repo.save(row);
      await this.audit.record(actor, { action: existing ? 'update' : 'create', table: 'cbc_term_comments', recordId: saved.id, oldValue: before, newValue: { comment } }, m);
      return saved;
    });
  }

  // ---- report ----

  async report(actor: Actor, learnerId: string, termId: string) {
    requirePermission(actor, Perm.cbc.view);
    const data = await this.buildReport(actor.schoolId, learnerId, termId);
    await this.audit.record(actor, { action: 'read', table: 'cbc_ratings', recordId: learnerId, newValue: { report: true, termId } });
    return data;
  }

  async reportPdf(actor: Actor, learnerId: string, termId: string): Promise<Buffer> {
    requirePermission(actor, Perm.cbc.print);
    const d = await this.buildReport(actor.schoolId, learnerId, termId);
    await this.audit.record(actor, { action: 'read', table: 'cbc_ratings', recordId: learnerId, newValue: { print: true, termId } });
    return renderPdf((doc) => {
      doc.fontSize(14).font('Helvetica-Bold').text(d.school, { align: 'center' });
      doc.fontSize(11).font('Helvetica').text(`Learner CBC report · ${d.term.name}`, { align: 'center' });
      doc.moveDown();
      doc.font('Helvetica-Bold').fontSize(11).text(d.learner.name);
      doc.font('Helvetica').fontSize(10).text(`Admission no: ${d.learner.admissionNo}    Class: ${d.cls.name}`);
      doc.text(`Class teacher: ${d.classTeacher ?? '—'}`);
      doc.moveDown();
      for (const area of d.areas) {
        doc.font('Helvetica-Bold').fontSize(11).text(area.name);
        for (const strand of area.strands) {
          doc.font('Helvetica-Bold').fontSize(9).text(strand.name);
          for (const sub of strand.subStrands) {
            doc.font('Helvetica').fontSize(9).text(`   ${sub.name}`, 50, doc.y, { width: 330, continued: false });
            const y = doc.y - 11;
            doc.text(sub.label ?? 'Not rated', 350, y, { width: 195, align: 'right' });
          }
        }
        doc.moveDown(0.5);
      }
      doc.moveDown();
      doc.font('Helvetica-Bold').fontSize(10).text('Class teacher comment');
      doc.font('Helvetica').fontSize(10).text(d.comment ?? 'No comment yet.');
      doc.moveDown(0.5);
      doc.fontSize(8).fillColor('#555').text(`Rating scale: ${d.scale.map((l) => `${l.code} = ${l.label}`).join('  |  ')}`).fillColor('#000');
    });
  }

  async shareReport(actor: Actor, learnerId: string, dto: ShareReportDto) {
    requirePermission(actor, Perm.cbc.share);
    const d = await this.buildReport(actor.schoolId, learnerId, dto.termId);
    const lines = [`${d.learner.name} · ${d.cls.name} · ${d.term.name}`];
    for (const area of d.areas) {
      lines.push(area.name);
      for (const strand of area.strands) {
        for (const sub of strand.subStrands) lines.push(`  ${strand.name} / ${sub.name}: ${sub.label ?? 'Not rated'}`);
      }
    }
    if (d.comment) lines.push(`Comment: ${d.comment}`);
    return this.messaging.share(actor, { page: 'cbc', recordId: learnerId, toRoles: dto.toRoles, title: dto.title, body: lines.join('\n').slice(0, 2000) });
  }

  // Save as CSV: one row per learner per sub-strand, for the class and term.
  async exportCsv(actor: Actor, q: CbcExportQueryDto): Promise<string> {
    requirePermission(actor, Perm.cbc.save);
    if (!q.classId || !q.termId || !q.learningAreaId) throw new BadRequestException('Choose a class, term and learning area to export');
    const { cls, term } = await this.checkContext(actor.schoolId, q.classId, q.termId, q.learningAreaId);
    const strands = await this.strandsWithSubs(actor.schoolId, q.classId, q.termId, q.learningAreaId);
    const subIds = strands.flatMap((s) => s.subStrands.map((x) => x.id));
    const pupils = await this.learners.find({ where: { schoolId: actor.schoolId, classId: q.classId, status: 'active' }, order: { lastName: 'ASC', firstName: 'ASC' } });
    const pupilIds = pupils.map((p) => p.id);
    const rated = pupilIds.length && subIds.length
      ? await this.ratings.find({ where: { schoolId: actor.schoolId, termId: q.termId, learnerId: In(pupilIds), subStrandId: In(subIds) } })
      : [];
    const scale = await this.currentScale(actor.schoolId);
    const areaNames = await this.areaNames(actor.schoolId, strands.map((s) => s.learningAreaId));
    const esc = (v: unknown) => {
      const s = v === null || v === undefined ? '' : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const header = ['admission_no', 'learner', 'class', 'term', 'learning_area', 'strand', 'sub_strand', 'rating', 'rating_label'];
    const lines: string[] = [];
    for (const p of pupils) {
      for (const s of strands) {
        for (const sub of s.subStrands) {
          const r = rated.find((x) => x.learnerId === p.id && x.subStrandId === sub.id)?.rating ?? '';
          lines.push(
            [p.admissionNo, `${p.lastName} ${p.firstName}`, cls.name, term.name, areaNames.get(s.learningAreaId) ?? '', s.name, sub.name, r, r ? labelFor(r, scale.labels) : '']
              .map(esc)
              .join(','),
          );
        }
      }
    }
    await this.audit.record(actor, { action: 'generate', table: 'cbc_ratings', recordId: q.classId, newValue: { save: 'csv', termId: q.termId, learners: pupils.length } });
    return [header.join(','), ...lines].join('\n');
  }

  // ---- internals ----

  private async currentScale(schoolId: string): Promise<{ labels: ScaleLabel[]; isDefault: boolean }> {
    const row = await this.scales.findOne({ where: { schoolId } });
    return row ? { labels: row.labels, isDefault: false } : { labels: DEFAULT_CBC_SCALE, isDefault: true };
  }

  private async findTerm(schoolId: string, termId: string): Promise<Term> {
    const term = await this.terms.findOne({ where: { id: termId, schoolId } });
    if (!term) throw new BadRequestException('Term not found for this school');
    return term;
  }

  private async findCbcClass(schoolId: string, classId: string): Promise<SchoolClass> {
    const cls = await this.classes.findOne({ where: { id: classId, schoolId } });
    if (!cls) throw new BadRequestException('Class not found for this school');
    if (!isCbcLevel(cls.level)) throw new BadRequestException(`${cls.name} is not Nursery to P7, so CBC ratings do not apply to it`);
    return cls;
  }

  // The class must be Nursery to P7, and the term and subject must belong to this school.
  private async checkContext(schoolId: string, classId: string, termId: string, learningAreaId: string) {
    const cls = await this.findCbcClass(schoolId, classId);
    const term = await this.findTerm(schoolId, termId);
    const area = await this.areas.findOne({ where: { id: learningAreaId, schoolId } });
    if (!area) throw new BadRequestException('Subject not found for this school');
    return { cls, term, area };
  }

  private async findStrand(schoolId: string, id: string): Promise<CbcStrand> {
    const row = await this.strands.findOne({ where: { id, schoolId } });
    if (!row) throw new NotFoundException('Strand not found');
    return row;
  }

  private async findSub(schoolId: string, id: string): Promise<CbcSubStrand> {
    const row = await this.subStrands.findOne({ where: { id, schoolId } });
    if (!row) throw new NotFoundException('Sub-strand not found');
    return row;
  }

  private async strandsWithSubs(schoolId: string, classId: string, termId: string, learningAreaId: string) {
    const strands = await this.strands.find({ where: { schoolId, classId, termId, learningAreaId }, order: { ordinal: 'ASC', name: 'ASC' } });
    if (!strands.length) return [];
    const subs = await this.subStrands.find({ where: { schoolId, strandId: In(strands.map((s) => s.id)) }, order: { ordinal: 'ASC', name: 'ASC' } });
    return strands.map((s) => ({
      id: s.id,
      name: s.name,
      ordinal: s.ordinal,
      classId: s.classId,
      termId: s.termId,
      learningAreaId: s.learningAreaId,
      subStrands: subs.filter((x) => x.strandId === s.id).map((x) => ({ id: x.id, name: x.name, ordinal: x.ordinal })),
    }));
  }

  private async areaNames(schoolId: string, ids: string[]): Promise<Map<string, string>> {
    const uniq = [...new Set(ids)];
    if (!uniq.length) return new Map();
    return new Map((await this.areas.find({ where: { schoolId, id: In(uniq) } })).map((a) => [a.id, a.name]));
  }

  // A sub-strand with ratings cannot be deleted. Checked inside the delete's transaction.
  private async refuseIfRated(m: EntityManager, schoolId: string, subIds: string[], message: string) {
    if (!subIds.length) return;
    const n = await m.getRepository(CbcRating).count({ where: { schoolId, subStrandId: In(subIds) } });
    if (n > 0) throw new ConflictException(message);
  }

  private async buildReport(schoolId: string, learnerId: string, termId: string): Promise<ReportData> {
    const learner = await this.learners.findOne({ where: { id: learnerId, schoolId } });
    if (!learner) throw new NotFoundException('Learner not found');
    if (!learner.classId) throw new BadRequestException('This learner is not in a class yet');
    const cls = await this.findCbcClass(schoolId, learner.classId);
    const term = await this.findTerm(schoolId, termId);
    const school = await this.schools.findOneOrFail({ where: { id: schoolId } });
    const strands = await this.strands.find({ where: { schoolId, classId: cls.id, termId }, order: { ordinal: 'ASC', name: 'ASC' } });
    const subs = strands.length ? await this.subStrands.find({ where: { schoolId, strandId: In(strands.map((s) => s.id)) }, order: { ordinal: 'ASC', name: 'ASC' } }) : [];
    const rated = await this.ratings.find({ where: { schoolId, termId, learnerId } });
    const scale = await this.currentScale(schoolId);
    const comment = await this.comments.findOne({ where: { schoolId, termId, learnerId } });
    const areaIds = [...new Set(strands.map((s) => s.learningAreaId))];
    const names = await this.areaNames(schoolId, areaIds);
    const teacher = cls.classTeacherId ? await this.users.findOne({ where: { id: cls.classTeacherId, schoolId } }) : null;
    const areas = areaIds.map((areaId) => ({
      learningAreaId: areaId,
      name: names.get(areaId) ?? '',
      strands: strands
        .filter((s) => s.learningAreaId === areaId)
        .map((s) => ({
          name: s.name,
          subStrands: subs
            .filter((x) => x.strandId === s.id)
            .map((x) => {
              const r = rated.find((y) => y.subStrandId === x.id)?.rating ?? null;
              return { name: x.name, rating: r, label: r ? labelFor(r, scale.labels) : null };
            }),
        })),
    }));
    return {
      school: school.name,
      learner: { id: learner.id, name: `${learner.firstName} ${learner.lastName}`, admissionNo: learner.admissionNo },
      cls: { id: cls.id, name: cls.name, level: cls.level },
      classTeacher: teacher?.fullName ?? null,
      term: { id: term.id, name: term.name },
      areas,
      comment: comment?.comment ?? null,
      commentAuthor: comment?.authorName ?? null,
      scale: scale.labels,
    };
  }
}
