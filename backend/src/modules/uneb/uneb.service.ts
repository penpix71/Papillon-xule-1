import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import { AuditService } from '../../common/audit/audit.service';
import { Actor } from '../../common/decorators';
import { renderPdf, watermark } from '../../common/pdf';
import { Perm, requirePermission, requireRole } from '../../common/permissions';
import { Learner } from '../learners/learner.entities';
import { SchoolService } from '../school/school.service';
import { AcademicYear, LearningArea, SchoolClass } from '../school/school.entities';
import { UNEB_EXAMS, UnebBatch, UnebCandidate, UnebEntry } from './uneb.entities';
import { AddCandidateDto, CreateBatchDto, SetSubjectsDto, SubmitDto, UpdateCandidateDto } from './dto';

const isUnique = (e: unknown) => (e as { code?: string }).code === '23505';
const SUBMITTED_LOCK = 'This batch is already submitted and locked';

export interface CandidateView {
  id: string;
  learnerId: string;
  indexNumber: string | null;
  firstName: string;
  lastName: string;
  admissionNo: string;
  className: string | null;
  subjects: { learningAreaId: string; code: string; name: string }[];
}

// UNEB batches for the P7 (PLE), S4 (UCE) and S6 (UACE) candidates. A draft can be changed freely.
// Submission locks the batch. After that only the head teacher may change it, with a reason, and every change is audited.
@Injectable()
export class UnebService {
  constructor(
    @InjectRepository(UnebBatch) private readonly batches: Repository<UnebBatch>,
    @InjectRepository(UnebCandidate) private readonly candidates: Repository<UnebCandidate>,
    @InjectRepository(UnebEntry) private readonly entries: Repository<UnebEntry>,
    @InjectRepository(Learner) private readonly learners: Repository<Learner>,
    @InjectRepository(LearningArea) private readonly areas: Repository<LearningArea>,
    @InjectRepository(AcademicYear) private readonly years: Repository<AcademicYear>,
    @InjectRepository(SchoolClass) private readonly classes: Repository<SchoolClass>,
    private readonly school: SchoolService,
    private readonly audit: AuditService,
  ) {}

  async listBatches(actor: Actor) {
    requirePermission(actor, Perm.uneb.view);
    const schoolId = actor.schoolId;
    const [rows, years, counts] = await Promise.all([
      this.batches.find({ where: { schoolId }, order: { createdAt: 'DESC' } }),
      this.years.find({ where: { schoolId } }),
      this.batches.query('SELECT batch_id AS "batchId", COUNT(*)::int AS n FROM uneb_candidates WHERE school_id = $1 GROUP BY batch_id', [schoolId]) as Promise<{ batchId: string; n: number }[]>,
    ]);
    const yearName = new Map(years.map((y) => [y.id, y.name]));
    const countBy = new Map(counts.map((c) => [c.batchId, Number(c.n)]));
    return rows.map((b) => ({ ...this.batchView(b, yearName.get(b.yearId) ?? ''), candidateCount: countBy.get(b.id) ?? 0 }));
  }

  async getBatch(actor: Actor, id: string) {
    requirePermission(actor, Perm.uneb.view);
    return this.detail(actor.schoolId, id);
  }

  async createBatch(actor: Actor, dto: CreateBatchDto) {
    requirePermission(actor, Perm.uneb.edit);
    const year = await this.years.findOne({ where: { id: dto.yearId, schoolId: actor.schoolId } });
    if (!year) throw new NotFoundException('Academic year not found');
    const exists = await this.batches.findOne({ where: { schoolId: actor.schoolId, yearId: dto.yearId, examLevel: dto.examLevel } });
    if (exists) throw new ConflictException(`A ${dto.examLevel} batch already exists for ${year.name}`);
    const row = await this.tx(
      async (m) => {
        const saved = await m.getRepository(UnebBatch).save(
          m.getRepository(UnebBatch).create({
            schoolId: actor.schoolId,
            yearId: dto.yearId,
            examLevel: dto.examLevel,
            status: 'draft',
            submissionRef: null,
            submittedAt: null,
            submittedByUserId: null,
            submittedByName: null,
          }),
        );
        await this.audit.record(actor, { action: 'create', table: 'uneb_batches', recordId: saved.id, newValue: { examLevel: dto.examLevel, yearId: dto.yearId } }, m);
        return saved;
      },
      `A ${dto.examLevel} batch already exists for ${year.name}`,
    );
    return this.batchView(row, year.name);
  }

  async addCandidate(actor: Actor, batchId: string, dto: AddCandidateDto) {
    requirePermission(actor, Perm.uneb.edit);
    const batch = await this.findBatch(actor.schoolId, batchId);
    this.assertOpenOrHead(actor, batch, dto.reason);

    const learner = await this.learners.findOne({ where: { id: dto.learnerId, schoolId: actor.schoolId } });
    if (!learner) throw new NotFoundException('Learner not found');
    if (learner.status !== 'active') throw new BadRequestException('Only active learners can be entered for an exam');
    const level = UNEB_EXAMS[batch.examLevel].classLevel;
    const cls = learner.classId ? await this.classes.findOne({ where: { id: learner.classId, schoolId: actor.schoolId } }) : null;
    if (!cls || cls.level !== level) throw new BadRequestException(`This learner is not in ${level}. Only ${level} learners sit the ${batch.examLevel}.`);

    const duplicate = await this.candidates.findOne({ where: { schoolId: actor.schoolId, batchId: batch.id, learnerId: dto.learnerId } });
    if (duplicate) throw new ConflictException('This learner is already a candidate in this batch');
    const indexNumber = dto.indexNumber?.trim() || null;
    if (indexNumber && (await this.indexTaken(actor.schoolId, batch.id, indexNumber))) {
      throw new ConflictException('That index number is already used in this batch');
    }

    return this.tx(
      async (m) => {
        const row = await m.getRepository(UnebCandidate).save(
          m.getRepository(UnebCandidate).create({ schoolId: actor.schoolId, batchId: batch.id, learnerId: dto.learnerId, indexNumber }),
        );
        await this.audit.record(
          actor,
          {
            action: 'create',
            table: 'uneb_candidates',
            recordId: row.id,
            newValue: { batchId: batch.id, learnerId: dto.learnerId, indexNumber, reason: dto.reason ?? null, afterSubmission: batch.status === 'submitted' },
          },
          m,
        );
        return row;
      },
      'This learner or index number is already in this batch',
    );
  }

  async updateCandidate(actor: Actor, candidateId: string, dto: UpdateCandidateDto) {
    requirePermission(actor, Perm.uneb.edit);
    const cand = await this.findCandidate(actor.schoolId, candidateId);
    const batch = await this.findBatch(actor.schoolId, cand.batchId);
    this.assertOpenOrHead(actor, batch, dto.reason);
    if (dto.indexNumber === undefined) return cand;

    const next = dto.indexNumber.trim() || null;
    const before = cand.indexNumber;
    if (next === before) return cand;
    if (next && (await this.indexTaken(actor.schoolId, batch.id, next, cand.id))) {
      throw new ConflictException('That index number is already used in this batch');
    }
    cand.indexNumber = next;
    return this.tx(
      async (m) => {
        const saved = await m.getRepository(UnebCandidate).save(cand);
        await this.audit.record(
          actor,
          {
            action: 'update',
            table: 'uneb_candidates',
            recordId: cand.id,
            oldValue: { indexNumber: before },
            newValue: { indexNumber: next, reason: dto.reason ?? null, afterSubmission: batch.status === 'submitted' },
          },
          m,
        );
        return saved;
      },
      'That index number is already used in this batch',
    );
  }

  // Replaces the subjects a candidate sits. Only subjects whose curriculum matches the exam are accepted.
  async setSubjects(actor: Actor, candidateId: string, dto: SetSubjectsDto) {
    requirePermission(actor, Perm.uneb.edit);
    const cand = await this.findCandidate(actor.schoolId, candidateId);
    const batch = await this.findBatch(actor.schoolId, cand.batchId);
    this.assertOpenOrHead(actor, batch, dto.reason);

    const allAreas = await this.areas.find({ where: { schoolId: actor.schoolId } });
    const byId = new Map(allAreas.map((a) => [a.id, a]));
    const chosen = dto.learningAreaIds.map((id) => byId.get(id));
    if (chosen.some((a) => !a)) throw new BadRequestException('One or more subjects were not found');
    const curriculum = UNEB_EXAMS[batch.examLevel].curriculum;
    const wrong = chosen.filter((a) => a!.curriculum !== curriculum);
    if (wrong.length) {
      throw new BadRequestException(`${wrong.map((a) => a!.code).join(', ')} is not a ${curriculum} subject. Set the subject's curriculum under School setup.`);
    }

    const current = await this.entries.find({ where: { schoolId: actor.schoolId, candidateId: cand.id } });
    const beforeCodes = current.map((e) => byId.get(e.learningAreaId)?.code ?? e.learningAreaId).sort();
    const newCodes = chosen.map((a) => a!.code).sort();
    await this.tx(
      async (m) => {
        await m.getRepository(UnebEntry).delete({ schoolId: actor.schoolId, candidateId: cand.id });
        if (dto.learningAreaIds.length) {
          await m.getRepository(UnebEntry).insert(
            dto.learningAreaIds.map((learningAreaId) => ({ schoolId: actor.schoolId, candidateId: cand.id, learningAreaId })),
          );
        }
        await this.audit.record(
          actor,
          {
            action: 'update',
            table: 'uneb_entries',
            recordId: cand.id,
            oldValue: { subjects: beforeCodes },
            newValue: { subjects: newCodes, reason: dto.reason ?? null, afterSubmission: batch.status === 'submitted' },
          },
          m,
        );
      },
      'The subjects could not be saved. Try again.',
    );
    return { candidateId: cand.id, subjects: newCodes };
  }

  // A candidate cannot be taken off a submitted batch. The index number or subjects are changed instead.
  async removeCandidate(actor: Actor, candidateId: string) {
    requirePermission(actor, Perm.uneb.edit);
    const cand = await this.findCandidate(actor.schoolId, candidateId);
    const batch = await this.findBatch(actor.schoolId, cand.batchId);
    if (batch.status === 'submitted') {
      throw new ConflictException('A submitted batch keeps its candidates. Change the index number or subjects instead.');
    }
    await this.tx(
      async (m) => {
        await m.getRepository(UnebEntry).delete({ schoolId: actor.schoolId, candidateId: cand.id });
        await m.getRepository(UnebCandidate).delete({ schoolId: actor.schoolId, id: cand.id });
        await this.audit.record(actor, { action: 'delete', table: 'uneb_candidates', recordId: cand.id, oldValue: { learnerId: cand.learnerId, indexNumber: cand.indexNumber } }, m);
      },
      'The candidate could not be removed. Try again.',
    );
    return { ok: true };
  }

  // Submitting needs uneb.submit (registrar, head teacher or DOS). The status change is conditional, so two requests cannot both lock it.
  async submit(actor: Actor, batchId: string, dto: SubmitDto) {
    requirePermission(actor, Perm.uneb.submit);
    const batch = await this.findBatch(actor.schoolId, batchId);
    if (batch.status === 'submitted') throw new ConflictException(SUBMITTED_LOCK);
    const rows = await this.loadCandidates(actor.schoolId, batch.id);
    if (rows.length === 0) throw new BadRequestException('Add at least one candidate before submitting');
    const withoutSubjects = rows.filter((r) => r.subjects.length === 0).length;
    if (withoutSubjects > 0) throw new BadRequestException(`${withoutSubjects} candidate(s) have no subjects. Add subjects before submitting.`);

    const submissionRef = dto.submissionRef?.trim() || null;
    await this.batches.manager.transaction(async (m) => {
      const res = await m.getRepository(UnebBatch).update(
        { id: batch.id, schoolId: actor.schoolId, status: 'draft' },
        { status: 'submitted', submittedAt: new Date(), submittedByUserId: actor.userId, submittedByName: actor.name.slice(0, 80), submissionRef },
      );
      if (!res.affected) throw new ConflictException(SUBMITTED_LOCK);
      await this.audit.record(
        actor,
        { action: 'submit', table: 'uneb_batches', recordId: batch.id, oldValue: { status: 'draft' }, newValue: { status: 'submitted', candidates: rows.length, submissionRef } },
        m,
      );
    });
    return this.detail(actor.schoolId, batch.id);
  }

  // Candidate list as a PDF. Printing is audited and stops while the school is frozen (PrintFreezeGuard).
  async pdf(actor: Actor, batchId: string): Promise<Buffer> {
    requirePermission(actor, Perm.uneb.print);
    const batch = await this.findBatch(actor.schoolId, batchId);
    const year = await this.years.findOne({ where: { id: batch.yearId, schoolId: actor.schoolId } });
    const school = await this.school.getSchool(actor.schoolId);
    const rows = await this.loadCandidates(actor.schoolId, batch.id);
    const exam = UNEB_EXAMS[batch.examLevel];
    await this.audit.record(actor, { action: 'read', table: 'uneb_batches', recordId: batch.id, newValue: { print: true, candidates: rows.length } });

    const submittedLine =
      batch.status === 'submitted'
        ? `Submitted${batch.submittedAt ? ` on ${batch.submittedAt.toISOString().slice(0, 10)}` : ''}${batch.submissionRef ? `   Ref ${batch.submissionRef}` : ''}`
        : 'Draft, not yet submitted to UNEB';

    return renderPdf((doc) => {
      if (batch.status !== 'submitted') watermark(doc, 'DRAFT');
      doc.fontSize(16).font('Helvetica-Bold').text(school.name, { align: 'center' });
      doc.fontSize(11).font('Helvetica-Bold').text(exam.label, { align: 'center' });
      doc.fontSize(10).font('Helvetica').text(`Exam year ${year?.name ?? ''}   ${submittedLine}`, { align: 'center' });
      doc.moveDown();

      type Cell = [string, number, number];
      const HEAD: Cell[] = [
        ['Index no.', 50, 90],
        ['Candidate', 145, 170],
        ['Adm. no.', 320, 80],
        ['Class', 405, 55],
        ['Subjects', 465, 80],
      ];
      const writeRow = (cells: Cell[], bold: boolean, repeatHeader: boolean) => {
        doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);
        const h = Math.max(...cells.map(([t, , w]) => doc.heightOfString(t, { width: w })));
        if (doc.y + h > doc.page.maxY()) {
          doc.addPage();
          if (repeatHeader) writeRow(HEAD, true, false);
        }
        const top = doc.y;
        for (const [t, x, w] of cells) doc.text(t, x, top, { width: w });
        doc.y = top + h + 4;
      };
      writeRow(HEAD, true, false);
      for (const r of rows) {
        writeRow(
          [
            [r.indexNumber ?? '—', 50, 90],
            [`${r.lastName} ${r.firstName}`, 145, 170],
            [r.admissionNo, 320, 80],
            [r.className ?? '', 405, 55],
            [r.subjects.map((s) => s.code).join(' '), 465, 80],
          ],
          false,
          true,
        );
      }
      doc.moveDown();
      doc.font('Helvetica-Bold').fontSize(10).text(`${rows.length} candidate(s)`);
    });
  }

  // Candidate list as CSV. Needs uneb.save. The export is audited, because it leaves the system.
  async csv(actor: Actor, batchId: string): Promise<string> {
    requirePermission(actor, Perm.uneb.save);
    const batch = await this.findBatch(actor.schoolId, batchId);
    const rows = await this.loadCandidates(actor.schoolId, batch.id);
    const esc = (v: unknown) => {
      const s = v === null || v === undefined ? '' : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const header = ['index_number', 'admission_no', 'first_name', 'last_name', 'class', 'exam', 'subjects'];
    const lines = rows.map((r) =>
      [r.indexNumber ?? '', r.admissionNo, r.firstName, r.lastName, r.className ?? '', batch.examLevel, r.subjects.map((s) => s.code).join(' ')]
        .map(esc)
        .join(','),
    );
    await this.audit.record(actor, { action: 'read', table: 'uneb_batches', recordId: batch.id, newValue: { export: 'csv', rows: rows.length } });
    return [header.join(','), ...lines].join('\n');
  }

  // Read the batch with its candidates. Used after reads and after submission (the caller has already checked its own permission).
  private async detail(schoolId: string, id: string) {
    const batch = await this.findBatch(schoolId, id);
    const year = await this.years.findOne({ where: { id: batch.yearId, schoolId } });
    const candidates = await this.loadCandidates(schoolId, batch.id);
    return { ...this.batchView(batch, year?.name ?? ''), candidates };
  }

  private batchView(b: UnebBatch, yearName: string) {
    const exam = UNEB_EXAMS[b.examLevel];
    return { ...b, examLabel: exam.label, classLevel: exam.classLevel, curriculum: exam.curriculum, yearName };
  }

  // After submission the head teacher alone may change a candidate, and must give a reason.
  private assertOpenOrHead(actor: Actor, batch: UnebBatch, reason: string | undefined): void {
    if (batch.status !== 'submitted') return;
    requireRole(actor, 'head_teacher');
    if (!reason || reason.trim().length < 5) throw new BadRequestException('Give a reason for changing a submitted batch');
  }

  private async loadCandidates(schoolId: string, batchId: string): Promise<CandidateView[]> {
    const cands = await this.candidates.find({ where: { schoolId, batchId } });
    if (cands.length === 0) return [];
    const [learners, entries, areas, classes] = await Promise.all([
      this.learners.find({ where: { schoolId, id: In(cands.map((c) => c.learnerId)) } }),
      this.entries.find({ where: { schoolId, candidateId: In(cands.map((c) => c.id)) } }),
      this.areas.find({ where: { schoolId } }),
      this.classes.find({ where: { schoolId } }),
    ]);
    const learnerById = new Map(learners.map((l) => [l.id, l]));
    const areaById = new Map(areas.map((a) => [a.id, a]));
    const classById = new Map(classes.map((c) => [c.id, c.name]));
    const subjectsBy = new Map<string, CandidateView['subjects']>();
    for (const e of entries) {
      const a = areaById.get(e.learningAreaId);
      const list = subjectsBy.get(e.candidateId) ?? [];
      list.push({ learningAreaId: e.learningAreaId, code: a?.code ?? '', name: a?.name ?? '' });
      subjectsBy.set(e.candidateId, list);
    }
    return cands
      .map((c) => {
        const l = learnerById.get(c.learnerId);
        return {
          id: c.id,
          learnerId: c.learnerId,
          indexNumber: c.indexNumber,
          firstName: l?.firstName ?? '',
          lastName: l?.lastName ?? '',
          admissionNo: l?.admissionNo ?? '',
          className: l?.classId ? classById.get(l.classId) ?? null : null,
          subjects: (subjectsBy.get(c.id) ?? []).sort((x, y) => x.code.localeCompare(y.code)),
        };
      })
      .sort((x, y) => x.lastName.localeCompare(y.lastName) || x.firstName.localeCompare(y.firstName));
  }

  private async indexTaken(schoolId: string, batchId: string, indexNumber: string, exceptId?: string): Promise<boolean> {
    const row = await this.candidates.findOne({ where: { schoolId, batchId, indexNumber } });
    return !!row && row.id !== exceptId;
  }

  private tx<T>(fn: (m: EntityManager) => Promise<T>, conflict: string): Promise<T> {
    return this.batches.manager.transaction(fn).catch((e) => {
      if (isUnique(e)) throw new ConflictException(conflict);
      throw e;
    });
  }

  private async findBatch(schoolId: string, id: string): Promise<UnebBatch> {
    const row = await this.batches.findOne({ where: { id, schoolId } });
    if (!row) throw new NotFoundException('UNEB batch not found');
    return row;
  }

  private async findCandidate(schoolId: string, id: string): Promise<UnebCandidate> {
    const row = await this.candidates.findOne({ where: { id, schoolId } });
    if (!row) throw new NotFoundException('Candidate not found');
    return row;
  }
}
