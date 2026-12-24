import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import { AuditService } from '../../common/audit/audit.service';
import { Actor } from '../../common/decorators';
import { renderPdf } from '../../common/pdf';
import { Perm, requirePermission } from '../../common/permissions';
import { RoleAssignment, User } from '../users/user.entities';
import { LearningArea, SchoolClass, School, Term } from '../school/school.entities';
import { MessagingService } from '../messaging/messaging.service';
import { TermPeriod, TimetableSlot } from './timetable.entities';
import { findClash, findPeriodOverlap, Clash, SlotLike, TimeRange } from './timetable.clash';
import { buildDays, DAY_NAMES, gridToText, GridDay, NameMaps } from './timetable.grid';
import { CreatePeriodDto, CreateSlotDto, GridQueryDto, ShareTimetableDto, UpdatePeriodDto, UpdateSlotDto } from './dto';

// Roles that can be put on a timetable. Anyone else is not a teacher.
export const TEACHING_ROLES = ['head_teacher', 'dos', 'hod', 'class_teacher', 'teacher'];

const UNIQUE_TERM_PERIOD_NAME_MESSAGE = 'A period with this name already exists on that weekday';

interface TermState {
  slots: TimetableSlot[];
  times: Map<string, TimeRange & { weekday: number }>;
  names: NameMaps;
}

function emptyNames(): NameMaps {
  return { classes: new Map(), areas: new Map(), teachers: new Map() };
}

function validateTimes(startTime: string, endTime: string) {
  if (startTime >= endTime) throw new BadRequestException('The end time must be after the start time');
}

function slotSnapshot(s: TimetableSlot) {
  return { classId: s.classId, learningAreaId: s.learningAreaId, teacherId: s.teacherId, room: s.room, weekday: s.weekday, periodId: s.periodId };
}

// Lock per school and term. Two writes to the same term wait for each other, so a double booking cannot slip through.
async function lockTerm(m: EntityManager, schoolId: string, termId: string) {
  await m.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`timetable:${schoolId}:${termId}`]);
}

@Injectable()
export class TimetableService {
  constructor(
    @InjectRepository(TermPeriod) private readonly periods: Repository<TermPeriod>,
    @InjectRepository(TimetableSlot) private readonly slots: Repository<TimetableSlot>,
    @InjectRepository(Term) private readonly terms: Repository<Term>,
    @InjectRepository(SchoolClass) private readonly classes: Repository<SchoolClass>,
    @InjectRepository(LearningArea) private readonly areas: Repository<LearningArea>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(RoleAssignment) private readonly roles: Repository<RoleAssignment>,
    @InjectRepository(School) private readonly schools: Repository<School>,
    private readonly audit: AuditService,
    private readonly messaging: MessagingService,
  ) {}

  // ---- periods ----

  async listPeriods(actor: Actor, termId: string): Promise<TermPeriod[]> {
    requirePermission(actor, Perm.timetable.view);
    await this.findTerm(actor.schoolId, termId);
    const rows = await this.periods.find({ where: { schoolId: actor.schoolId, termId } });
    return rows.sort((a, b) => a.weekday - b.weekday || a.startTime.localeCompare(b.startTime));
  }

  async createPeriod(actor: Actor, dto: CreatePeriodDto): Promise<TermPeriod> {
    requirePermission(actor, Perm.timetable.edit);
    validateTimes(dto.startTime, dto.endTime);
    await this.findTerm(actor.schoolId, dto.termId);
    return this.periods.manager.transaction(async (m) => {
      await lockTerm(m, actor.schoolId, dto.termId);
      const repo = m.getRepository(TermPeriod);
      const sameDay = await repo.find({ where: { schoolId: actor.schoolId, termId: dto.termId, weekday: dto.weekday } });
      if (sameDay.some((p) => p.name === dto.name)) throw new ConflictException(UNIQUE_TERM_PERIOD_NAME_MESSAGE);
      const overlap = findPeriodOverlap({ weekday: dto.weekday, startTime: dto.startTime, endTime: dto.endTime }, sameDay);
      if (overlap) {
        throw new ConflictException(
          `Period clash: ${overlap.name} already runs ${DAY_NAMES[dto.weekday]} ${overlap.startTime}-${overlap.endTime}, which overlaps this period`,
        );
      }
      const saved = await repo.save(repo.create({ schoolId: actor.schoolId, ...dto }));
      await this.audit.record(actor, { action: 'create', table: 'timetable_periods', recordId: saved.id, newValue: dto }, m);
      return saved;
    });
  }

  async updatePeriod(actor: Actor, id: string, dto: UpdatePeriodDto): Promise<TermPeriod> {
    requirePermission(actor, Perm.timetable.edit);
    return this.periods.manager.transaction(async (m) => {
      const repo = m.getRepository(TermPeriod);
      const period = await repo.findOne({ where: { id, schoolId: actor.schoolId } });
      if (!period) throw new NotFoundException('Period not found');
      const next = { name: dto.name ?? period.name, startTime: dto.startTime ?? period.startTime, endTime: dto.endTime ?? period.endTime };
      validateTimes(next.startTime, next.endTime);
      await lockTerm(m, actor.schoolId, period.termId);
      const sameDay = await repo.find({ where: { schoolId: actor.schoolId, termId: period.termId, weekday: period.weekday } });
      if (sameDay.some((p) => p.id !== id && p.name === next.name)) throw new ConflictException(UNIQUE_TERM_PERIOD_NAME_MESSAGE);
      const overlap = findPeriodOverlap({ id, weekday: period.weekday, startTime: next.startTime, endTime: next.endTime }, sameDay);
      if (overlap) {
        throw new ConflictException(
          `Period clash: ${overlap.name} already runs ${DAY_NAMES[period.weekday]} ${overlap.startTime}-${overlap.endTime}, which overlaps this period`,
        );
      }
      const before = { name: period.name, startTime: period.startTime, endTime: period.endTime };
      Object.assign(period, next);
      const saved = await repo.save(period);
      // Moving a period can bring two lessons into the same time. Check the whole term before saving.
      const state = await this.loadTermState(m, actor.schoolId, period.termId);
      for (const s of state.slots) {
        const t = state.times.get(s.periodId);
        if (t) this.assertNoClash(state, s, t);
      }
      await this.audit.record(actor, { action: 'update', table: 'timetable_periods', recordId: id, oldValue: before, newValue: next }, m);
      return saved;
    });
  }

  async deletePeriod(actor: Actor, id: string): Promise<{ id: string }> {
    requirePermission(actor, Perm.timetable.edit);
    return this.periods.manager.transaction(async (m) => {
      const repo = m.getRepository(TermPeriod);
      const period = await repo.findOne({ where: { id, schoolId: actor.schoolId } });
      if (!period) throw new NotFoundException('Period not found');
      const used = await m.getRepository(TimetableSlot).count({ where: { schoolId: actor.schoolId, periodId: id } });
      if (used > 0) throw new ConflictException(`${used} lesson${used === 1 ? ' uses' : 's use'} this period. Remove ${used === 1 ? 'it' : 'them'} first.`);
      await repo.delete({ id, schoolId: actor.schoolId });
      await this.audit.record(actor, { action: 'delete', table: 'timetable_periods', recordId: id, oldValue: { name: period.name, weekday: period.weekday, startTime: period.startTime, endTime: period.endTime } }, m);
      return { id };
    });
  }

  // ---- slots ----

  async listSlots(actor: Actor, filter: { termId: string; classId?: string; teacherId?: string }) {
    requirePermission(actor, Perm.timetable.view);
    await this.findTerm(actor.schoolId, filter.termId);
    const rows = await this.slots.find({
      where: {
        schoolId: actor.schoolId,
        termId: filter.termId,
        ...(filter.classId ? { classId: filter.classId } : {}),
        ...(filter.teacherId ? { teacherId: filter.teacherId } : {}),
      },
    });
    return this.present(actor.schoolId, rows);
  }

  async createSlot(actor: Actor, dto: CreateSlotDto) {
    requirePermission(actor, Perm.timetable.edit);
    await this.findTerm(actor.schoolId, dto.termId);
    await this.checkReferences(actor.schoolId, dto);
    return this.slots.manager.transaction(async (m) => {
      await lockTerm(m, actor.schoolId, dto.termId);
      const period = await this.periodFor(m, actor.schoolId, dto.termId, dto.periodId, dto.weekday);
      const state = await this.loadTermState(m, actor.schoolId, dto.termId);
      const candidate: SlotLike = {
        id: '',
        weekday: dto.weekday,
        classId: dto.classId,
        teacherId: dto.teacherId ?? null,
        room: dto.room || null,
      };
      this.assertNoClash(state, candidate, period);
      const repo = m.getRepository(TimetableSlot);
      const saved = await repo.save(
        repo.create({
          schoolId: actor.schoolId,
          termId: dto.termId,
          classId: dto.classId,
          learningAreaId: dto.learningAreaId,
          teacherId: dto.teacherId ?? null,
          room: dto.room || null,
          weekday: dto.weekday,
          periodId: dto.periodId,
        }),
      );
      await this.audit.record(actor, { action: 'create', table: 'timetable_slots', recordId: saved.id, newValue: slotSnapshot(saved) }, m);
      return (await this.present(actor.schoolId, [saved]))[0];
    });
  }

  async updateSlot(actor: Actor, id: string, dto: UpdateSlotDto) {
    requirePermission(actor, Perm.timetable.edit);
    const row = await this.slots.findOne({ where: { id, schoolId: actor.schoolId } });
    if (!row) throw new NotFoundException('Lesson not found');
    const next = {
      classId: dto.classId ?? row.classId,
      learningAreaId: dto.learningAreaId ?? row.learningAreaId,
      teacherId: dto.teacherId !== undefined ? dto.teacherId : row.teacherId,
      room: dto.room !== undefined ? dto.room || null : row.room,
      weekday: dto.weekday ?? row.weekday,
      periodId: dto.periodId ?? row.periodId,
    };
    await this.checkReferences(actor.schoolId, { classId: next.classId, learningAreaId: next.learningAreaId, teacherId: next.teacherId });
    return this.slots.manager.transaction(async (m) => {
      await lockTerm(m, actor.schoolId, row.termId);
      const period = await this.periodFor(m, actor.schoolId, row.termId, next.periodId, next.weekday);
      const state = await this.loadTermState(m, actor.schoolId, row.termId);
      this.assertNoClash(state, { id, ...next }, period);
      const before = slotSnapshot(row);
      Object.assign(row, next);
      const saved = await m.getRepository(TimetableSlot).save(row);
      await this.audit.record(actor, { action: 'update', table: 'timetable_slots', recordId: id, oldValue: before, newValue: slotSnapshot(saved) }, m);
      return (await this.present(actor.schoolId, [saved]))[0];
    });
  }

  async deleteSlot(actor: Actor, id: string): Promise<{ id: string }> {
    requirePermission(actor, Perm.timetable.edit);
    return this.slots.manager.transaction(async (m) => {
      const repo = m.getRepository(TimetableSlot);
      const row = await repo.findOne({ where: { id, schoolId: actor.schoolId } });
      if (!row) throw new NotFoundException('Lesson not found');
      await repo.delete({ id, schoolId: actor.schoolId });
      await this.audit.record(actor, { action: 'delete', table: 'timetable_slots', recordId: id, oldValue: slotSnapshot(row) }, m);
      return { id };
    });
  }

  // ---- views ----

  // The people who can be put on a timetable: active accounts that hold a teaching role.
  // Read here so a DOS can pick a teacher without the user-admin permission.
  async teachers(actor: Actor): Promise<{ id: string; name: string; roles: string[] }[]> {
    requirePermission(actor, Perm.timetable.view);
    const rows = await this.roles.find({ where: { schoolId: actor.schoolId, roleCode: In(TEACHING_ROLES) } });
    const userIds = [...new Set(rows.map((r) => r.userId))];
    if (userIds.length === 0) return [];
    const users = await this.users.find({ where: { schoolId: actor.schoolId, id: In(userIds), status: 'active' }, order: { fullName: 'ASC' } });
    const roleOf = new Map<string, string[]>();
    for (const r of rows) roleOf.set(r.userId, [...(roleOf.get(r.userId) ?? []), r.roleCode]);
    return users.map((u) => ({ id: u.id, name: u.fullName, roles: roleOf.get(u.id) ?? [] }));
  }

  async grid(actor: Actor, q: GridQueryDto) {
    requirePermission(actor, Perm.timetable.view);
    return this.buildGrid(actor.schoolId, q);
  }

  async printPdf(actor: Actor, q: GridQueryDto): Promise<Buffer> {
    requirePermission(actor, Perm.timetable.print);
    const g = await this.buildGrid(actor.schoolId, q);
    const school = await this.schools.findOneOrFail({ where: { id: actor.schoolId } });
    await this.audit.record(actor, { action: 'read', table: 'timetable_slots', recordId: g.scope.id, newValue: { print: true, scope: g.scope.kind, termId: q.termId } });
    return renderPdf((doc) => {
      doc.fontSize(14).font('Helvetica-Bold').text(school.name, { align: 'center' });
      doc.fontSize(11).font('Helvetica').text(`Timetable: ${g.scope.name} · ${g.termName}`, { align: 'center' });
      doc.moveDown();
      drawWeekGrid(doc, g.days, g.scope.kind);
    });
  }

  async exportCsv(actor: Actor, termId: string): Promise<string> {
    requirePermission(actor, Perm.timetable.save);
    await this.findTerm(actor.schoolId, termId);
    const rows = await this.slots.find({ where: { schoolId: actor.schoolId, termId } });
    const lines = await this.present(actor.schoolId, rows);
    const esc = (v: unknown) => {
      const s = v === null || v === undefined ? '' : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const header = ['weekday', 'period', 'start', 'end', 'class', 'subject', 'teacher', 'room'];
    const body = lines
      .sort((a, b) => a.weekday - b.weekday || a.startTime.localeCompare(b.startTime) || a.className.localeCompare(b.className))
      .map((r) => [DAY_NAMES[r.weekday], r.periodName, r.startTime, r.endTime, r.className, r.subject, r.teacher, r.room].map(esc).join(','));
    await this.audit.record(actor, { action: 'generate', table: 'timetable_slots', recordId: termId, newValue: { save: 'csv', rows: rows.length } });
    return [header.join(','), ...body].join('\n');
  }

  // Shares the class's or teacher's week with other roles through the existing share inbox.
  // The sharer needs timetable.share, and timetable.view because the share names a record.
  async share(actor: Actor, dto: ShareTimetableDto) {
    requirePermission(actor, Perm.timetable.share);
    const g = await this.buildGrid(actor.schoolId, dto);
    const body = `${g.scope.name} · ${g.termName}\n\n${gridToText(g.days, g.scope.kind)}`.slice(0, 2000);
    return this.messaging.share(actor, {
      page: 'timetable',
      recordId: g.scope.id,
      toRoles: dto.toRoles,
      title: dto.title,
      body,
    });
  }

  // ---- internals ----

  private async buildGrid(schoolId: string, q: { termId: string; classId?: string; teacherId?: string }) {
    if (!!q.classId === !!q.teacherId) throw new BadRequestException('Choose one class or one teacher');
    const term = await this.findTerm(schoolId, q.termId);
    const periods = await this.periods.find({ where: { schoolId, termId: q.termId } });
    const slots = await this.slots.find({
      where: { schoolId, termId: q.termId, ...(q.classId ? { classId: q.classId } : { teacherId: q.teacherId }) },
    });
    const names = await this.loadNames(
      schoolId,
      [...slots.map((s) => s.classId), ...(q.classId ? [q.classId] : [])],
      slots.map((s) => s.learningAreaId),
      slots.flatMap((s) => (s.teacherId ? [s.teacherId] : [])),
    );
    let scope: { kind: 'class' | 'teacher'; id: string; name: string };
    if (q.classId) {
      const cls = await this.classes.findOne({ where: { id: q.classId, schoolId } });
      if (!cls) throw new BadRequestException('Class not found for this school');
      scope = { kind: 'class', id: cls.id, name: cls.name };
    } else {
      const t = await this.findTeacher(schoolId, q.teacherId!);
      scope = { kind: 'teacher', id: t.id, name: t.fullName };
    }
    const days: GridDay[] = buildDays(periods, slots, names);
    return { termId: term.id, termName: term.name, scope, days };
  }

  private async findTerm(schoolId: string, termId: string): Promise<Term> {
    const term = await this.terms.findOne({ where: { id: termId, schoolId } });
    if (!term) throw new BadRequestException('Term not found for this school');
    return term;
  }

  private async findTeacher(schoolId: string, userId: string): Promise<User> {
    const user = await this.users.findOne({ where: { id: userId, schoolId } });
    if (!user) throw new NotFoundException('Teacher not found');
    return user;
  }

  // The period must belong to this term and fall on the slot's weekday.
  private async periodFor(m: EntityManager, schoolId: string, termId: string, periodId: string, weekday: number): Promise<TimeRange> {
    const p = await m.getRepository(TermPeriod).findOne({ where: { id: periodId, schoolId, termId } });
    if (!p) throw new BadRequestException('Period not found in this term');
    if (p.weekday !== weekday) throw new BadRequestException(`That period is on ${DAY_NAMES[p.weekday]}, not ${DAY_NAMES[weekday]}`);
    return { startTime: p.startTime, endTime: p.endTime };
  }

  // The class, subject and teacher must exist in this school. A teacher must hold a teaching role and be active.
  private async checkReferences(schoolId: string, ref: { classId?: string; learningAreaId?: string; teacherId?: string | null }) {
    if (ref.classId) {
      const cls = await this.classes.findOne({ where: { id: ref.classId, schoolId } });
      if (!cls) throw new BadRequestException('Class not found for this school');
    }
    if (ref.learningAreaId) {
      const area = await this.areas.findOne({ where: { id: ref.learningAreaId, schoolId } });
      if (!area) throw new BadRequestException('Subject not found for this school');
    }
    if (ref.teacherId) {
      const user = await this.users.findOne({ where: { id: ref.teacherId, schoolId } });
      if (!user) throw new BadRequestException('Teacher not found for this school');
      if (user.status !== 'active') throw new BadRequestException(`${user.fullName} is not an active account`);
      const teaches = await this.roles.findOne({ where: { schoolId, userId: ref.teacherId, roleCode: In(TEACHING_ROLES) } });
      if (!teaches) throw new BadRequestException(`${user.fullName} does not hold a teaching role`);
    }
  }

  private async loadNames(schoolId: string, classIds: string[], areaIds: string[], teacherIds: string[]): Promise<NameMaps> {
    const uniq = (xs: string[]) => [...new Set(xs)];
    const cIds = uniq(classIds);
    const aIds = uniq(areaIds);
    const tIds = uniq(teacherIds);
    const names = emptyNames();
    if (cIds.length) for (const c of await this.classes.find({ where: { schoolId, id: In(cIds) } })) names.classes.set(c.id, c.name);
    if (aIds.length) for (const a of await this.areas.find({ where: { schoolId, id: In(aIds) } })) names.areas.set(a.id, a.name);
    if (tIds.length) for (const u of await this.users.find({ where: { schoolId, id: In(tIds) } })) names.teachers.set(u.id, u.fullName);
    return names;
  }

  // Everything a clash check needs, read inside the term lock.
  private async loadTermState(m: EntityManager, schoolId: string, termId: string): Promise<TermState> {
    const slots = await m.getRepository(TimetableSlot).find({ where: { schoolId, termId } });
    const periods = await m.getRepository(TermPeriod).find({ where: { schoolId, termId } });
    const times = new Map(periods.map((p) => [p.id, { weekday: p.weekday, startTime: p.startTime, endTime: p.endTime }]));
    const names = await this.loadNames(
      schoolId,
      slots.map((s) => s.classId),
      slots.map((s) => s.learningAreaId),
      slots.flatMap((s) => (s.teacherId ? [s.teacherId] : [])),
    );
    return { slots, times, names };
  }

  // Throws a 409 that names the other lesson the candidate collides with.
  private assertNoClash(state: TermState, candidate: SlotLike, time: TimeRange) {
    const others = state.slots.flatMap((s) => {
      const t = state.times.get(s.periodId);
      return t ? [{ slot: s as SlotLike, time: t }] : [];
    });
    const clash = findClash(candidate, time, others);
    if (!clash) return;
    const row = state.slots.find((s) => s.id === clash.slot.id);
    const t = row ? state.times.get(row.periodId) : undefined;
    throw new ConflictException(this.clashMessage(clash, row, t, state.names));
  }

  private clashMessage(clash: Clash, row: TimetableSlot | undefined, t: (TimeRange & { weekday: number }) | undefined, names: NameMaps): string {
    if (!row || !t) return 'This clashes with another lesson in the timetable';
    const when = `${DAY_NAMES[t.weekday]} ${t.startTime}-${t.endTime}`;
    const cls = names.classes.get(row.classId) ?? 'another class';
    const subject = names.areas.get(row.learningAreaId) ?? 'a lesson';
    const what = `${cls} ${subject}`;
    if (clash.kind === 'teacher') return `Teacher clash: ${names.teachers.get(row.teacherId ?? '') ?? 'this teacher'} already teaches ${what} on ${when}.`;
    if (clash.kind === 'class') return `Class clash: ${cls} already has ${subject} on ${when}.`;
    return `Room clash: room ${row.room} is already booked for ${what} on ${when}.`;
  }

  // Adds names and the period's times to slot rows, for the page and the CSV.
  private async present(schoolId: string, rows: TimetableSlot[]) {
    if (!rows.length) return [];
    const periodIds = [...new Set(rows.map((r) => r.periodId))];
    const periods = await this.periods.find({ where: { schoolId, id: In(periodIds) } });
    const pMap = new Map(periods.map((p) => [p.id, p]));
    const names = await this.loadNames(
      schoolId,
      rows.map((r) => r.classId),
      rows.map((r) => r.learningAreaId),
      rows.flatMap((r) => (r.teacherId ? [r.teacherId] : [])),
    );
    return rows.map((r) => {
      const p = pMap.get(r.periodId);
      return {
        id: r.id,
        termId: r.termId,
        classId: r.classId,
        className: names.classes.get(r.classId) ?? '',
        learningAreaId: r.learningAreaId,
        subject: names.areas.get(r.learningAreaId) ?? '',
        teacherId: r.teacherId,
        teacher: r.teacherId ? names.teachers.get(r.teacherId) ?? '' : '',
        room: r.room ?? '',
        weekday: r.weekday,
        periodId: r.periodId,
        periodName: p?.name ?? '',
        startTime: p?.startTime ?? '',
        endTime: p?.endTime ?? '',
      };
    });
  }
}

// Columns are the days, rows are the periods in order. A cell shows the time, the subject and who teaches it (or the class, for a teacher).
function drawWeekGrid(doc: PDFKit.PDFDocument, days: GridDay[], scope: 'class' | 'teacher') {
  if (days.length === 0) {
    doc.fontSize(10).font('Helvetica').text('No periods are set for this term yet.');
    return;
  }
  const left = doc.page.margins.left;
  const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const colW = width / days.length;
  const bottom = doc.page.height - doc.page.margins.bottom;
  let y = doc.y;

  doc.font('Helvetica-Bold').fontSize(9);
  const headH = Math.max(...days.map((d) => doc.heightOfString(d.label, { width: colW - 8 }))) + 8;
  days.forEach((d, i) => {
    doc.rect(left + i * colW, y, colW, headH).fillAndStroke('#eeeeee', '#999999');
    doc.fillColor('#000000').text(d.label, left + i * colW + 4, y + 4, { width: colW - 8, align: 'center' });
  });
  y += headH;

  const rows = Math.max(...days.map((d) => d.periods.length));
  for (let r = 0; r < rows; r++) {
    const texts = days.map((d) => {
      const p = d.periods[r];
      if (!p) return '';
      if (!p.cell) return `${p.startTime}-${p.endTime}\nFree`;
      const who = scope === 'class' ? p.cell.teacher : p.cell.className;
      const room = p.cell.room ? `Room ${p.cell.room}` : '';
      return [`${p.startTime}-${p.endTime}`, p.cell.subject, who, room].filter(Boolean).join('\n');
    });
    doc.font('Helvetica').fontSize(8);
    const h = Math.max(24, ...texts.map((t) => (t ? doc.heightOfString(t, { width: colW - 8 }) : 0))) + 8;
    if (y + h > bottom) {
      doc.addPage();
      y = doc.page.margins.top;
    }
    texts.forEach((t, i) => {
      const x = left + i * colW;
      doc.rect(x, y, colW, h).stroke('#999999');
      if (t) doc.fillColor('#000000').text(t, x + 4, y + 4, { width: colW - 8 });
    });
    y += h;
  }
}
