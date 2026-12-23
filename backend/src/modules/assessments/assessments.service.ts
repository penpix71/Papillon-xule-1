import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import { AuditService } from '../../common/audit/audit.service';
import { Actor } from '../../common/decorators';
import { Perm, requirePermission } from '../../common/permissions';
import { SchoolService } from '../school/school.service';
import { Learner } from '../learners/learner.entities';
import { Assessment, Mark } from './assessment.entities';
import { CreateAssessmentDto, MarkEntryDto } from './dto';

export interface MarkConflict {
  learnerId: string;
  reason: string;
  current?: { score: number | null; absent: boolean };
  updatedAt?: Date;
}

@Injectable()
export class AssessmentsService {
  constructor(
    @InjectRepository(Assessment) private readonly assessments: Repository<Assessment>,
    @InjectRepository(Mark) private readonly marks: Repository<Mark>,
    @InjectRepository(Learner) private readonly learners: Repository<Learner>,
    private readonly school: SchoolService,
    private readonly audit: AuditService,
  ) {}

  async list(actor: Actor, filter: { classId?: string; learningAreaId?: string; termId?: string }) {
    requirePermission(actor, Perm.marks.view);
    return this.assessments.find({
      where: {
        schoolId: actor.schoolId,
        ...(filter.classId ? { classId: filter.classId } : {}),
        ...(filter.learningAreaId ? { learningAreaId: filter.learningAreaId } : {}),
        ...(filter.termId ? { termId: filter.termId } : {}),
      },
      order: { createdAt: 'DESC' },
    });
  }

  async create(actor: Actor, dto: CreateAssessmentDto): Promise<Assessment> {
    requirePermission(actor, Perm.marks.setup);
    await this.school.getClass(actor.schoolId, dto.classId);
    await this.school.getArea(actor.schoolId, dto.learningAreaId);
    let termId = dto.termId;
    if (termId) {
      const terms = await this.school.listTerms(actor.schoolId);
      if (!terms.some((t) => t.id === termId)) throw new BadRequestException('Term not found for this school');
    } else {
      termId = (await this.school.currentTerm(actor.schoolId)).id;
    }
    const row = await this.assessments.save(
      this.assessments.create({
        schoolId: actor.schoolId,
        classId: dto.classId,
        learningAreaId: dto.learningAreaId,
        termId,
        title: dto.title,
        kind: dto.kind ?? 'test',
        maxScore: dto.maxScore,
        weight: dto.weight,
        status: 'open',
        createdByUserId: actor.userId,
      }),
    );
    await this.audit.record(actor, { action: 'create', table: 'assessments', recordId: row.id, newValue: { ...dto, termId } });
    return row;
  }

  // The class list with each learner's current mark, so the teacher sees the whole class at once.
  async detail(actor: Actor, id: string) {
    requirePermission(actor, Perm.marks.view);
    const a = await this.findAssessment(actor.schoolId, id);
    const pupils = await this.learners.find({
      where: { schoolId: actor.schoolId, classId: a.classId, status: 'active' },
      order: { lastName: 'ASC', firstName: 'ASC' },
    });
    const marks = pupils.length
      ? await this.marks.find({ where: { schoolId: actor.schoolId, assessmentId: id, learnerId: In(pupils.map((p) => p.id)) } })
      : [];
    const byLearner = new Map(marks.map((m) => [m.learnerId, m]));
    return {
      ...a,
      rows: pupils.map((p) => {
        const m = byLearner.get(p.id);
        return {
          learnerId: p.id,
          admissionNo: p.admissionNo,
          name: `${p.firstName} ${p.lastName}`,
          score: m?.score ?? null,
          absent: m?.absent ?? false,
          updatedAt: m?.updatedAt ?? null,
        };
      }),
    };
  }

  // Used by the marks screen and by offline sync. Only works while the assessment is open.
  async enterMarks(actor: Actor, assessmentId: string, entries: MarkEntryDto[], _opts: { sync?: boolean } = {}) {
    requirePermission(actor, Perm.marks.edit);
    return this.assessments.manager.transaction(async (m) => {
      const a = await m.getRepository(Assessment).findOne({
        where: { id: assessmentId, schoolId: actor.schoolId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!a) throw new NotFoundException('Assessment not found');
      await this.school.assertTermOpen(actor.schoolId, a.termId);
      if (a.status !== 'open') {
        throw new ConflictException(
          a.status === 'moderated'
            ? 'Marks are moderated and can no longer change. Only the DOS can reopen them.'
            : 'Marks are locked and can no longer change. Only the DOS can reopen them.',
        );
      }

      const pupils = await m.getRepository(Learner).find({ where: { schoolId: actor.schoolId, classId: a.classId, status: 'active' } });
      const pupilIds = new Set(pupils.map((p) => p.id));
      const repo = m.getRepository(Mark);
      const conflicts: MarkConflict[] = [];
      let applied = 0;

      for (const e of entries) {
        if (!pupilIds.has(e.learnerId)) {
          conflicts.push({ learnerId: e.learnerId, reason: 'Not an active learner in this class' });
          continue;
        }
        const absent = e.absent === true;
        const score = absent ? null : e.score ?? null;
        if (score !== null && (score < 0 || score > a.maxScore)) {
          throw new BadRequestException(`A score must be between 0 and ${a.maxScore}`);
        }
        const existing = await repo.findOne({ where: { schoolId: actor.schoolId, assessmentId, learnerId: e.learnerId } });
        if (e.baseUpdatedAt && existing && existing.updatedAt > new Date(e.baseUpdatedAt)) {
          conflicts.push({
            learnerId: e.learnerId,
            reason: 'Changed on the server since this device last saw it',
            current: { score: existing.score, absent: existing.absent },
            updatedAt: existing.updatedAt,
          });
          continue;
        }
        if (existing && existing.score === score && existing.absent === absent) continue;

        const before = existing ? { score: existing.score, absent: existing.absent } : null;
        const row = existing ?? repo.create({ schoolId: actor.schoolId, assessmentId, learnerId: e.learnerId });
        row.score = score;
        row.absent = absent;
        row.enteredByUserId = actor.userId;
        await repo.save(row);
        await this.audit.record(
          actor,
          { action: 'update', table: 'marks', recordId: row.id, oldValue: before, newValue: { score, absent } },
          m,
        );
        applied += 1;
      }
      return { assessmentId, applied, conflicts };
    });
  }

  async moderate(actor: Actor, id: string): Promise<Assessment> {
    requirePermission(actor, Perm.marks.moderate);
    return this.transition(actor, id, ['open'], 'moderate', async (a, m) => {
      const pupils = await m.getRepository(Learner).find({ where: { schoolId: actor.schoolId, classId: a.classId, status: 'active' } });
      const marks = await m.getRepository(Mark).find({ where: { schoolId: actor.schoolId, assessmentId: a.id } });
      const have = new Set(marks.map((x) => x.learnerId));
      const missing = pupils.filter((p) => !have.has(p.id)).length;
      if (missing > 0) {
        throw new BadRequestException(`${missing} learner(s) have no mark or absent flag yet. Finish entering marks before moderation.`);
      }
      a.status = 'moderated';
      a.moderatedByUserId = actor.userId;
      a.moderatedAt = new Date();
    });
  }

  async lock(actor: Actor, id: string): Promise<Assessment> {
    requirePermission(actor, Perm.marks.lock);
    return this.transition(actor, id, ['moderated'], 'lock', (a) => {
      a.status = 'locked';
      a.lockedByUserId = actor.userId;
      a.lockedAt = new Date();
    });
  }

  async reopen(actor: Actor, id: string, reason: string): Promise<Assessment> {
    requirePermission(actor, Perm.marks.reopen);
    return this.transition(actor, id, ['moderated', 'locked'], 'reopen', (a) => {
      a.status = 'open';
      a.reopenReason = reason;
      a.reopenedByUserId = actor.userId;
      a.reopenedAt = new Date();
    }, { reason });
  }

  private async transition(
    actor: Actor,
    id: string,
    from: Assessment['status'][],
    action: 'moderate' | 'lock' | 'reopen',
    change: (a: Assessment, m: EntityManager) => void | Promise<void>,
    extra?: Record<string, unknown>,
  ): Promise<Assessment> {
    return this.assessments.manager.transaction(async (m) => {
      const a = await m.getRepository(Assessment).findOne({
        where: { id, schoolId: actor.schoolId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!a) throw new NotFoundException('Assessment not found');
      if (!from.includes(a.status)) {
        throw new ConflictException(`This assessment is ${a.status}. It cannot ${action} from that state.`);
      }
      const before = a.status;
      await change(a, m);
      const saved = await m.getRepository(Assessment).save(a);
      await this.audit.record(
        actor,
        { action: action === 'moderate' ? 'moderate' : action === 'lock' ? 'lock' : 'reopen', table: 'assessments', recordId: id, oldValue: { status: before }, newValue: { status: saved.status, ...(extra ?? {}) } },
        m,
      );
      return saved;
    });
  }

  private async findAssessment(schoolId: string, id: string): Promise<Assessment> {
    const a = await this.assessments.findOne({ where: { id, schoolId } });
    if (!a) throw new NotFoundException('Assessment not found');
    return a;
  }
}
