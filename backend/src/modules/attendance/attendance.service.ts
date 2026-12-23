import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AuditService } from '../../common/audit/audit.service';
import { Actor } from '../../common/decorators';
import { Perm, requirePermission } from '../../common/permissions';
import { todayIso } from '../../common/util';
import { SchoolService } from '../school/school.service';
import { Guardian, Learner } from '../learners/learner.entities';
import { MessagingService } from '../messaging/messaging.service';
import { AttendanceRecord } from './attendance.entities';
import { ABSENCE_ALERT_AFTER, absenceRun } from './streak';
import { SaveRegisterDto } from './dto';

export interface RegisterSaveInput {
  classId: string;
  date: string;
  entries: { learnerId: string; status: string; baseUpdatedAt?: string }[];
}

export interface Conflict {
  learnerId: string;
  reason: string;
  current?: string;
  updatedAt?: Date;
}

@Injectable()
export class AttendanceService {
  constructor(
    @InjectRepository(AttendanceRecord) private readonly records: Repository<AttendanceRecord>,
    @InjectRepository(Learner) private readonly learners: Repository<Learner>,
    @InjectRepository(Guardian) private readonly guardians: Repository<Guardian>,
    private readonly school: SchoolService,
    private readonly messaging: MessagingService,
    private readonly audit: AuditService,
  ) {}

  async register(actor: Actor, classId: string, date: string) {
    requirePermission(actor, Perm.attendance.view);
    const day = date.slice(0, 10);
    const cls = await this.school.getClass(actor.schoolId, classId);
    const pupils = await this.learners.find({
      where: { schoolId: actor.schoolId, classId, status: 'active' },
      order: { lastName: 'ASC', firstName: 'ASC' },
    });
    const marks = pupils.length
      ? await this.records.find({ where: { schoolId: actor.schoolId, onDate: day, learnerId: In(pupils.map((p) => p.id)) } })
      : [];
    const byLearner = new Map(marks.map((r) => [r.learnerId, r]));
    return {
      classId,
      className: cls.name,
      date: day,
      entries: pupils.map((p) => {
        const r = byLearner.get(p.id);
        return {
          learnerId: p.id,
          admissionNo: p.admissionNo,
          name: `${p.firstName} ${p.lastName}`,
          status: r?.status ?? null,
          updatedAt: r?.updatedAt ?? null,
        };
      }),
    };
  }

  // Used by the register screen and by offline sync. Sync passes entries with baseUpdatedAt.
  async saveRegister(actor: Actor, input: RegisterSaveInput) {
    requirePermission(actor, Perm.attendance.edit);
    const day = input.date.slice(0, 10);
    const cls = await this.school.getClass(actor.schoolId, input.classId);

    // A class teacher marks only their own class. Other roles that can mark attendance may mark any class.
    const broad = ['head_teacher', 'dos', 'hod', 'teacher'].some((r) => actor.roles.includes(r));
    if (!broad && actor.roles.includes('class_teacher') && cls.classTeacherId !== actor.userId) {
      throw new ForbiddenException("Only this class's teacher can mark its register");
    }
    if (day > todayIso()) throw new BadRequestException('A register cannot be marked for a future date');
    await this.school.assertDateOpen(actor.schoolId, day);

    const pupils = await this.learners.find({ where: { schoolId: actor.schoolId, classId: input.classId, status: 'active' } });
    const pupilIds = new Set(pupils.map((p) => p.id));
    const conflicts: Conflict[] = [];
    const absentNow: string[] = [];
    let applied = 0;

    await this.records.manager.transaction(async (m) => {
      const repo = m.getRepository(AttendanceRecord);
      for (const e of input.entries) {
        if (!pupilIds.has(e.learnerId)) {
          conflicts.push({ learnerId: e.learnerId, reason: 'Not an active learner in this class' });
          continue;
        }
        const existing = await repo.findOne({ where: { schoolId: actor.schoolId, learnerId: e.learnerId, onDate: day } });
        if (e.baseUpdatedAt && existing && existing.updatedAt > new Date(e.baseUpdatedAt)) {
          conflicts.push({
            learnerId: e.learnerId,
            reason: 'Changed on the server since this device last saw it',
            current: existing.status,
            updatedAt: existing.updatedAt,
          });
          continue;
        }
        if (existing && existing.status === e.status) continue;

        const before = existing ? existing.status : null;
        const row = existing ?? repo.create({ schoolId: actor.schoolId, learnerId: e.learnerId, classId: input.classId, onDate: day });
        row.status = e.status as AttendanceRecord['status'];
        row.markedByUserId = actor.userId;
        await repo.save(row);
        await this.audit.record(
          actor,
          { action: 'mark', table: 'attendance_records', recordId: row.id, oldValue: { status: before }, newValue: { status: e.status, date: day } },
          m,
        );
        applied += 1;
        if (e.status === 'absent') absentNow.push(e.learnerId);
      }
    });

    // Parent alerts go out after the register commits, so a failed save never sends a text.
    for (const learnerId of absentNow) {
      const learner = pupils.find((p) => p.id === learnerId);
      if (learner) await this.absenceAlert(actor.schoolId, learner);
    }
    return { classId: input.classId, date: day, applied, conflicts };
  }

  // Once per streak: the reference includes the first absent day, so a third absence does not text again.
  private async absenceAlert(schoolId: string, learner: Learner): Promise<void> {
    const history = await this.records.find({
      where: { schoolId, learnerId: learner.id },
      order: { onDate: 'DESC' },
      take: 15,
    });
    const run = absenceRun(history.map((h) => ({ date: h.onDate, status: h.status })));
    if (run.length < ABSENCE_ALERT_AFTER || !run.startDate) return;

    const guardian = await this.guardians.findOne({
      where: { schoolId, learnerId: learner.id, isPrimary: true, receivesSms: true },
    });
    if (!guardian?.phone) return;

    await this.messaging.queue(schoolId, {
      to: guardian.phone,
      body: `${learner.firstName} ${learner.lastName} (${learner.admissionNo}) has been absent from school for ${run.length} school days since ${run.startDate}. Please contact the school.`,
      learnerId: learner.id,
      guardianId: guardian.id,
      reference: `absence-alert:${learner.id}:${run.startDate}:${guardian.id}`,
    });
  }
}
