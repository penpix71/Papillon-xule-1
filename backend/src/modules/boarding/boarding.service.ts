import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, In, IsNull, Repository } from 'typeorm';
import { AuditService } from '../../common/audit/audit.service';
import { Actor } from '../../common/decorators';
import { Perm, requirePermission } from '../../common/permissions';
import { renderPdf } from '../../common/pdf';
import { todayIso } from '../../common/util';
import { SchoolService } from '../school/school.service';
import { SchoolClass, Term } from '../school/school.entities';
import { Guardian, Learner } from '../learners/learner.entities';
import { MessagingService } from '../messaging/messaging.service';
import { BoardingPlace, BoardingRollEntry, Dormitory, Exeat, ROLL_STATUSES } from './boarding.entities';
import { AllocateDto, BoardingShareDto, DATE_RE, DormitoryDto, ExeatDto, ReleaseDto, SaveRollDto, UpdateDormitoryDto } from './dto';

const isUnique = (e: unknown) => (e as { code?: string }).code === '23505';
// Only the warden or the head teacher decides an exeat. Other roles with boarding.edit cannot.
const EXEAT_DECIDERS = ['warden', 'head_teacher'];

// A bed-day runs from allocation to release (or open-ended when not released). Both ends are counted.
function coversDate(from: string, to: string | null, day: string): boolean {
  return from <= day && (to === null || to >= day);
}

export interface RollRow {
  learnerId: string;
  admissionNo: string;
  name: string;
  className: string | null;
  dormitoryId: string;
  dormitoryName: string | null;
  status: string | null;
  note: string | null;
  onExeat: boolean;
  exeatKind: string | null;
}

@Injectable()
export class BoardingService {
  constructor(
    @InjectRepository(Dormitory) private readonly dorms: Repository<Dormitory>,
    @InjectRepository(BoardingPlace) private readonly places: Repository<BoardingPlace>,
    @InjectRepository(BoardingRollEntry) private readonly roll: Repository<BoardingRollEntry>,
    @InjectRepository(Exeat) private readonly exeats: Repository<Exeat>,
    @InjectRepository(Learner) private readonly learners: Repository<Learner>,
    @InjectRepository(Guardian) private readonly guardians: Repository<Guardian>,
    @InjectRepository(Term) private readonly terms: Repository<Term>,
    private readonly school: SchoolService,
    private readonly messaging: MessagingService,
    private readonly audit: AuditService,
  ) {}

  // ---- dormitories ----

  async listDormitories(actor: Actor, termId?: string) {
    const dorms = await this.dorms.find({ where: { schoolId: actor.schoolId }, order: { name: 'ASC' } });
    const term = termId ? await this.term(actor.schoolId, termId) : await this.currentTermOrNull(actor.schoolId);
    const active = term ? await this.places.find({ where: { schoolId: actor.schoolId, termId: term.id, releasedOn: IsNull() } }) : [];
    return dorms.map((d) => ({ ...d, occupied: active.filter((p) => p.dormitoryId === d.id).length }));
  }

  async createDormitory(actor: Actor, dto: DormitoryDto): Promise<Dormitory> {
    try {
      return await this.dorms.manager.transaction(async (m) => {
        const repo = m.getRepository(Dormitory);
        const row = await repo.save(repo.create({ schoolId: actor.schoolId, name: dto.name, sex: dto.sex, capacity: dto.capacity }));
        await this.audit.record(actor, { action: 'create', table: 'dormitories', recordId: row.id, newValue: { name: dto.name, sex: dto.sex, capacity: dto.capacity } }, m);
        return row;
      });
    } catch (e) {
      if (isUnique(e)) throw new ConflictException('A dormitory with that name already exists');
      throw e;
    }
  }

  async updateDormitory(actor: Actor, id: string, dto: UpdateDormitoryDto): Promise<Dormitory> {
    const row = await this.dormitory(actor.schoolId, id);
    const term = await this.currentTermOrNull(actor.schoolId);
    const occupied = term ? await this.activeCount(actor.schoolId, term.id, row.id) : 0;
    const nextSex = dto.sex ?? row.sex;
    const nextCapacity = dto.capacity ?? row.capacity;
    if (nextCapacity < occupied) throw new ConflictException(`This dormitory has ${occupied} boarders. Capacity cannot go below that.`);
    if (nextSex !== row.sex && occupied > 0) throw new ConflictException('Move or release the boarders before changing the dormitory sex.');
    const before = { name: row.name, sex: row.sex, capacity: row.capacity };
    Object.assign(row, { name: dto.name ?? row.name, sex: nextSex, capacity: nextCapacity });
    try {
      return await this.dorms.manager.transaction(async (m) => {
        const saved = await m.getRepository(Dormitory).save(row);
        await this.audit.record(actor, { action: 'update', table: 'dormitories', recordId: id, oldValue: before, newValue: dto }, m);
        return saved;
      });
    } catch (e) {
      if (isUnique(e)) throw new ConflictException('A dormitory with that name already exists');
      throw e;
    }
  }

  // ---- beds ----

  // Learners who are boarders and have no active bed in the term yet.
  async candidates(actor: Actor, termId?: string) {
    const term = await this.term(actor.schoolId, termId);
    const boarders = await this.learners.find({ where: { schoolId: actor.schoolId, boarding: true, status: 'active' }, order: { lastName: 'ASC', firstName: 'ASC' } });
    const placed = new Set(
      (await this.places.find({ where: { schoolId: actor.schoolId, termId: term.id, releasedOn: IsNull() } })).map((p) => p.learnerId),
    );
    const classes = await this.classNames(actor.schoolId);
    return boarders
      .filter((l) => !placed.has(l.id))
      .map((l) => ({ id: l.id, admissionNo: l.admissionNo, name: `${l.firstName} ${l.lastName}`, gender: l.gender, className: l.classId ? classes.get(l.classId) ?? null : null }));
  }

  async listPlaces(actor: Actor, opts: { termId?: string; dormitoryId?: string; includeReleased?: boolean }) {
    const term = await this.term(actor.schoolId, opts.termId);
    const where: Record<string, unknown> = { schoolId: actor.schoolId, termId: term.id };
    if (opts.dormitoryId) where.dormitoryId = opts.dormitoryId;
    if (!opts.includeReleased) where.releasedOn = IsNull();
    const rows = await this.places.find({ where: where as never, order: { allocatedOn: 'DESC' }, take: 500 });
    const [learners, dorms] = await Promise.all([this.learnersById(actor.schoolId, rows.map((r) => r.learnerId)), this.dorms.find({ where: { schoolId: actor.schoolId } })]);
    const dormName = new Map(dorms.map((d) => [d.id, d.name]));
    return rows.map((p) => {
      const l = learners.get(p.learnerId);
      return { ...p, learnerName: l ? `${l.firstName} ${l.lastName}` : null, admissionNo: l?.admissionNo ?? null, dormitoryName: dormName.get(p.dormitoryId) ?? null };
    });
  }

  // A boy goes only to a boys' dormitory, a girl only to a girls'. Capacity and one active bed per term are checked under a row lock.
  async allocate(actor: Actor, dto: AllocateDto) {
    const term = await this.openTerm(actor.schoolId, dto.termId);
    const learner = await this.learner(actor.schoolId, dto.learnerId);
    if (!learner.boarding) throw new BadRequestException('Only a learner marked as a boarder can be given a bed. Update the learner profile first.');
    if (learner.status !== 'active') throw new ConflictException('Only an active learner can be given a bed');
    const needSex = learner.gender === 'male' ? 'boys' : 'girls';
    const dormRow = await this.dormitory(actor.schoolId, dto.dormitoryId);
    if (dormRow.sex !== needSex) {
      throw new ConflictException(`${learner.firstName} can only be placed in a ${needSex === 'boys' ? 'boys' : 'girls'} dormitory`);
    }
    return this.places.manager.transaction(async (m) => {
      // Locking the dormitory row serialises two allocations to the same dormitory.
      const locked = await m.getRepository(Dormitory).findOne({ where: { id: dormRow.id, schoolId: actor.schoolId }, lock: { mode: 'pessimistic_write' } });
      if (!locked) throw new NotFoundException('Dormitory not found');
      const placeRepo = m.getRepository(BoardingPlace);
      const active = await placeRepo.find({ where: { schoolId: actor.schoolId, termId: term.id, releasedOn: IsNull() } });
      if (active.some((p) => p.learnerId === learner.id)) throw new ConflictException('This learner already has an active bed this term. Release it first.');
      if (active.filter((p) => p.dormitoryId === locked.id).length >= locked.capacity) throw new ConflictException(`${locked.name} is full`);
      const row = await placeRepo.save(
        placeRepo.create({
          schoolId: actor.schoolId,
          learnerId: learner.id,
          dormitoryId: locked.id,
          termId: term.id,
          allocatedOn: dto.allocatedOn,
          releasedOn: null,
          recordedByUserId: actor.userId,
          recordedByName: actor.name,
        }),
      );
      await this.audit.record(actor, { action: 'create', table: 'boarding_places', recordId: row.id, newValue: { learnerId: learner.id, dormitoryId: locked.id, termId: term.id, allocatedOn: dto.allocatedOn } }, m);
      return row;
    });
  }

  async release(actor: Actor, placeId: string, dto: ReleaseDto) {
    const place = await this.places.findOne({ where: { id: placeId, schoolId: actor.schoolId } });
    if (!place) throw new NotFoundException('Bed not found');
    await this.openTerm(actor.schoolId, place.termId);
    if (place.releasedOn) throw new ConflictException('This bed is already released');
    if (dto.releasedOn < place.allocatedOn) throw new BadRequestException('The release date cannot be before the allocation date');
    const before = { releasedOn: null };
    place.releasedOn = dto.releasedOn;
    return this.places.manager.transaction(async (m) => {
      const saved = await m.getRepository(BoardingPlace).save(place);
      await this.audit.record(actor, { action: 'update', table: 'boarding_places', recordId: placeId, oldValue: before, newValue: { releasedOn: dto.releasedOn } }, m);
      return saved;
    });
  }

  // ---- roll ----

  // Boarders with a bed on that date, with their roll mark and any approved exeat covering the date.
  async getRoll(actor: Actor, date: string, termId?: string) {
    const term = await this.term(actor.schoolId, termId);
    const placements = await this.boardersOn(actor.schoolId, term.id, date);
    const ids = placements.map((p) => p.learnerId);
    const [learnerMap, classes, dorms, entries, approved] = await Promise.all([
      this.learnersById(actor.schoolId, ids),
      this.classNames(actor.schoolId),
      this.dorms.find({ where: { schoolId: actor.schoolId } }),
      ids.length ? this.roll.find({ where: { schoolId: actor.schoolId, rollDate: date, learnerId: In(ids) } }) : Promise.resolve([]),
      ids.length ? this.exeats.find({ where: { schoolId: actor.schoolId, learnerId: In(ids), status: 'approved' } }) : Promise.resolve([]),
    ]);
    const dormName = new Map(dorms.map((d) => [d.id, d]));
    const entryBy = new Map(entries.map((e) => [e.learnerId, e]));
    const rows: RollRow[] = [];
    for (const p of placements) {
      const l = learnerMap.get(p.learnerId);
      if (!l || l.status !== 'active') continue;
      const away = approved.find((x) => x.learnerId === p.learnerId && x.fromOn <= date && date <= x.toOn) ?? null;
      const e = entryBy.get(p.learnerId);
      rows.push({
        learnerId: l.id,
        admissionNo: l.admissionNo,
        name: `${l.firstName} ${l.lastName}`,
        className: l.classId ? classes.get(l.classId) ?? null : null,
        dormitoryId: p.dormitoryId,
        dormitoryName: dormName.get(p.dormitoryId)?.name ?? null,
        status: e?.status ?? null,
        note: e?.note ?? null,
        onExeat: !!away,
        exeatKind: away?.kind ?? null,
      });
    }
    rows.sort((a, b) => a.name.localeCompare(b.name));
    const count = (s: string) => rows.filter((r) => r.status === s).length;
    return {
      date,
      termId: term.id,
      termName: term.name,
      rows,
      counts: {
        total: rows.length,
        present: count('present'),
        absent: count('absent'),
        exeat: count('exeat'),
        notTaken: rows.filter((r) => r.status === null).length,
      },
    };
  }

  // Saves the marks for a date. Taking it again updates the rows. One audit row covers the whole save.
  async saveRoll(actor: Actor, dto: SaveRollDto) {
    if (dto.date > todayIso()) throw new BadRequestException('A roll cannot be taken for a future date');
    const term = await this.openTerm(actor.schoolId, dto.termId);
    const ids = dto.entries.map((e) => e.learnerId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('A learner appears more than once on this roll');
    for (const e of dto.entries) {
      if (!(ROLL_STATUSES as readonly string[]).includes(e.status)) throw new BadRequestException(`Unknown roll status: ${e.status}`);
    }
    const boarders = new Set((await this.boardersOn(actor.schoolId, term.id, dto.date)).map((p) => p.learnerId));
    const outside = ids.filter((id) => !boarders.has(id));
    if (outside.length) throw new BadRequestException('Some learners have no bed in this term on that date');

    const [learnerMap, approved] = await Promise.all([
      this.learnersById(actor.schoolId, ids),
      this.exeats.find({ where: { schoolId: actor.schoolId, learnerId: In(ids), status: 'approved' } }),
    ]);
    for (const e of dto.entries) {
      const away = approved.some((x) => x.learnerId === e.learnerId && x.fromOn <= dto.date && dto.date <= x.toOn);
      const who = learnerMap.get(e.learnerId)?.admissionNo ?? e.learnerId;
      if (away && e.status === 'present') throw new ConflictException(`${who} is on an approved exeat on ${dto.date}. Mark them as exeat.`);
      if (!away && e.status === 'exeat') throw new ConflictException(`${who} has no approved exeat covering ${dto.date}`);
    }

    await this.roll.manager.transaction(async (m) => {
      const repo = m.getRepository(BoardingRollEntry);
      const existing = await repo.find({ where: { schoolId: actor.schoolId, rollDate: dto.date, learnerId: In(ids) } });
      const byLearner = new Map(existing.map((r) => [r.learnerId, r]));
      for (const e of dto.entries) {
        const row = byLearner.get(e.learnerId) ?? repo.create({ schoolId: actor.schoolId, rollDate: dto.date, learnerId: e.learnerId });
        row.status = e.status;
        row.note = e.note?.trim() ? e.note.trim() : null;
        row.recordedByUserId = actor.userId;
        row.recordedByName = actor.name;
        await repo.save(row);
      }
      const tally = Object.fromEntries(ROLL_STATUSES.map((s) => [s, dto.entries.filter((e) => e.status === s).length]));
      await this.audit.record(actor, { action: 'update', table: 'boarding_roll_entries', recordId: dto.date, newValue: { termId: term.id, marked: dto.entries.length, ...tally } }, m);
    });
    return this.getRoll(actor, dto.date, term.id);
  }

  async rollCsv(actor: Actor, from: string, to: string): Promise<string> {
    if (!DATE_RE.test(from) || !DATE_RE.test(to) || from > to) throw new BadRequestException('Give a from and to date, with from on or before to');
    const rows = await this.roll.find({ where: { schoolId: actor.schoolId, rollDate: Between(from, to) }, order: { rollDate: 'ASC' } });
    const [learnerMap, classes] = await Promise.all([this.learnersById(actor.schoolId, rows.map((r) => r.learnerId)), this.classNames(actor.schoolId)]);
    const esc = (v: unknown) => {
      const s = v === null || v === undefined ? '' : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const header = ['date', 'admission_no', 'learner', 'class', 'status', 'note', 'recorded_by'];
    const lines = rows.map((r) => {
      const l = learnerMap.get(r.learnerId);
      return [r.rollDate, l?.admissionNo, l ? `${l.firstName} ${l.lastName}` : '', l?.classId ? classes.get(l.classId) : '', r.status, r.note, r.recordedByName].map(esc).join(',');
    });
    await this.audit.record(actor, { action: 'generate', table: 'boarding_roll_entries', recordId: null, newValue: { save: 'csv', from, to, rows: rows.length } });
    return [header.join(','), ...lines].join('\n');
  }

  async rollPdf(actor: Actor, date: string, termId?: string): Promise<Buffer> {
    const roll = await this.getRoll(actor, date, termId);
    const { name } = await this.school.getSchool(actor.schoolId);
    await this.audit.record(actor, { action: 'generate', table: 'boarding_roll_entries', recordId: date, newValue: { print: 'roll', rows: roll.rows.length } });
    const label = (s: string | null) => (s ? s : 'not taken');
    return renderPdf((doc) => {
      doc.fontSize(16).font('Helvetica-Bold').text(name, { align: 'center' });
      doc.fontSize(12).text(`Boarding roll for ${date} (${roll.termName})`, { align: 'center' });
      doc.moveDown();
      doc.font('Helvetica').fontSize(10);
      doc.text(`Boarders: ${roll.counts.total}   Present: ${roll.counts.present}   Absent: ${roll.counts.absent}   Exeat: ${roll.counts.exeat}   Not taken: ${roll.counts.notTaken}`);
      doc.moveDown();
      roll.rows.forEach((r, i) => {
        doc.text(`${i + 1}. ${r.name} (${r.admissionNo})  ${r.className ?? ''}  ${r.dormitoryName ?? ''}  ${label(r.status)}${r.note ? ' - ' + r.note : ''}`);
      });
    });
  }

  // Shares the roll counts for a date through the existing share inbox.
  async shareRoll(actor: Actor, dto: BoardingShareDto) {
    requirePermission(actor, Perm.boarding.view);
    const roll = await this.getRoll(actor, dto.date);
    const c = roll.counts;
    const body = `Boarding roll ${dto.date} (${roll.termName}): ${c.total} boarders. Present ${c.present}, absent ${c.absent}, on exeat ${c.exeat}, not yet taken ${c.notTaken}.`;
    return this.messaging.share(actor, { page: 'boarding', toRoles: dto.toRoles, title: dto.title, body });
  }

  // ---- exeats ----

  async listExeats(actor: Actor, opts: { status?: string; learnerId?: string }) {
    const where: Record<string, unknown> = { schoolId: actor.schoolId };
    if (opts.status) where.status = opts.status;
    if (opts.learnerId) where.learnerId = opts.learnerId;
    const rows = await this.exeats.find({ where: where as never, order: { createdAt: 'DESC' }, take: 300 });
    const learnerMap = await this.learnersById(actor.schoolId, rows.map((r) => r.learnerId));
    return rows.map((r) => {
      const l = learnerMap.get(r.learnerId);
      return { ...r, learnerName: l ? `${l.firstName} ${l.lastName}` : null, admissionNo: l?.admissionNo ?? null };
    });
  }

  async createExeat(actor: Actor, dto: ExeatDto): Promise<Exeat> {
    if (dto.fromOn > dto.toOn) throw new BadRequestException('The return date cannot be before the leave date');
    const learner = await this.learner(actor.schoolId, dto.learnerId);
    if (learner.status !== 'active') throw new ConflictException('Only an active learner can be given an exeat');
    const existing = await this.exeats.find({ where: { schoolId: actor.schoolId, learnerId: learner.id } });
    if (existing.some((x) => x.status !== 'declined' && x.fromOn <= dto.toOn && x.toOn >= dto.fromOn)) {
      throw new ConflictException('This learner already has an exeat or leave-out covering these dates');
    }
    return this.exeats.manager.transaction(async (m) => {
      const repo = m.getRepository(Exeat);
      const row = await repo.save(
        repo.create({
          schoolId: actor.schoolId,
          learnerId: learner.id,
          kind: dto.kind,
          fromOn: dto.fromOn,
          toOn: dto.toOn,
          reason: dto.reason,
          status: 'pending',
          recordedByUserId: actor.userId,
          recordedByName: actor.name,
        }),
      );
      await this.audit.record(actor, { action: 'create', table: 'exeats', recordId: row.id, newValue: { learnerId: learner.id, kind: dto.kind, fromOn: dto.fromOn, toOn: dto.toOn } }, m);
      return row;
    });
  }

  async decideExeat(actor: Actor, id: string, decision: 'approved' | 'declined') {
    if (!actor.roles.some((r) => EXEAT_DECIDERS.includes(r))) {
      throw new ForbiddenException('Only the warden or the head teacher can approve or decline an exeat');
    }
    const row = await this.exeatOf(actor.schoolId, id);
    if (row.status !== 'pending') throw new ConflictException(`This request is already ${row.status}`);
    const before = { status: row.status };
    row.status = decision;
    row.decidedByUserId = actor.userId;
    row.decidedByName = actor.name;
    row.decidedAt = new Date();
    return this.exeats.manager.transaction(async (m) => {
      const saved = await m.getRepository(Exeat).save(row);
      await this.audit.record(actor, { action: decision === 'approved' ? 'approve' : 'reject', table: 'exeats', recordId: id, oldValue: before, newValue: { status: decision } }, m);
      return saved;
    });
  }

  // Texts each parent with SMS consent the decision. The reference includes the decision, so a repeat sends nothing new.
  async notifyExeat(actor: Actor, id: string): Promise<{ recipients: number }> {
    const row = await this.exeatOf(actor.schoolId, id);
    if (row.status === 'pending') throw new ConflictException('Decide the request before texting parents');
    const learner = await this.learner(actor.schoolId, row.learnerId);
    const guardians = await this.guardians.find({ where: { schoolId: actor.schoolId, learnerId: learner.id, receivesSms: true } });
    const withPhone = guardians.filter((g) => !!g.phone);
    if (withPhone.length === 0) throw new BadRequestException('No parent with a phone number and SMS consent is on file for this learner');
    const label = row.kind === 'exeat' ? 'exeat' : 'leave-out';
    const body = `Papillon Xule: the ${label} request for ${learner.firstName} ${learner.lastName} from ${row.fromOn} to ${row.toOn} has been ${row.status}. Contact the school office for details.`;
    const sent = new Set<string>();
    for (const g of withPhone) {
      const phone = g.phone as string;
      if (sent.has(phone)) continue;
      sent.add(phone);
      await this.messaging.queue(actor.schoolId, {
        to: phone,
        body,
        reference: `boarding-exeat:${row.id}:${row.status}:${phone}`,
        learnerId: learner.id,
        guardianId: g.id,
        createdByUserId: actor.userId,
      });
    }
    await this.audit.record(actor, { action: 'send', table: 'exeats', recordId: row.id, newValue: { audience: 'parent', recipients: sent.size } });
    return { recipients: sent.size };
  }

  // ---- internals ----

  private async dormitory(schoolId: string, id: string): Promise<Dormitory> {
    const row = await this.dorms.findOne({ where: { id, schoolId } });
    if (!row) throw new NotFoundException('Dormitory not found');
    return row;
  }

  private async learner(schoolId: string, id: string): Promise<Learner> {
    const row = await this.learners.findOne({ where: { id, schoolId } });
    if (!row) throw new NotFoundException('Learner not found');
    return row;
  }

  private async exeatOf(schoolId: string, id: string): Promise<Exeat> {
    const row = await this.exeats.findOne({ where: { id, schoolId } });
    if (!row) throw new NotFoundException('Exeat request not found');
    return row;
  }

  private async term(schoolId: string, termId?: string): Promise<Term> {
    if (!termId) return this.school.currentTerm(schoolId);
    const row = await this.terms.findOne({ where: { id: termId, schoolId } });
    if (!row) throw new NotFoundException('Term not found');
    return row;
  }

  // Writes to beds and the roll stop when the term is closed, the same as attendance.
  private async openTerm(schoolId: string, termId?: string): Promise<Term> {
    const term = await this.term(schoolId, termId);
    if (term.isClosed) throw new ConflictException(`${term.name} is closed. Ask the head teacher to open it under School setup before changing boarding records.`);
    return term;
  }

  private async currentTermOrNull(schoolId: string): Promise<Term | null> {
    return this.terms.findOne({ where: { schoolId, isCurrent: true } });
  }

  private async activeCount(schoolId: string, termId: string, dormitoryId: string): Promise<number> {
    return this.places.count({ where: { schoolId, termId, dormitoryId, releasedOn: IsNull() } });
  }

  private async boardersOn(schoolId: string, termId: string, date: string): Promise<BoardingPlace[]> {
    const rows = await this.places.find({ where: { schoolId, termId } });
    return rows.filter((p) => coversDate(p.allocatedOn, p.releasedOn, date));
  }

  private async learnersById(schoolId: string, ids: string[]): Promise<Map<string, Learner>> {
    if (ids.length === 0) return new Map();
    const rows = await this.learners.find({ where: { schoolId, id: In([...new Set(ids)]) } });
    return new Map(rows.map((l) => [l.id, l]));
  }

  private async classNames(schoolId: string): Promise<Map<string, string>> {
    const classes: SchoolClass[] = await this.school.listClasses(schoolId);
    return new Map(classes.map((c) => [c.id, c.name]));
  }
}
