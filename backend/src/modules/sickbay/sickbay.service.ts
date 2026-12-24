import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, In, LessThanOrEqual, MoreThanOrEqual, Repository } from 'typeorm';
import { AuditService } from '../../common/audit/audit.service';
import { Actor } from '../../common/decorators';
import { Perm, requirePermission } from '../../common/permissions';
import { renderPdf } from '../../common/pdf';
import { todayIso } from '../../common/util';
import { SchoolService } from '../school/school.service';
import { SchoolClass } from '../school/school.entities';
import { Guardian, Learner } from '../learners/learner.entities';
import { MessagingService } from '../messaging/messaging.service';
import { SickbayOutcome, SickbayVisit } from './sickbay.entities';
import { DATE_RE, DischargeDto, UpdateVisitDto, VisitDto, VisitShareDto } from './dto';

const OUTCOME_LABEL: Record<string, string> = {
  returned_to_class: 'returned to class',
  sent_home: 'sent home',
  referred: 'referred',
};

@Injectable()
export class SickbayService {
  constructor(
    @InjectRepository(SickbayVisit) private readonly visits: Repository<SickbayVisit>,
    @InjectRepository(Learner) private readonly learners: Repository<Learner>,
    @InjectRepository(Guardian) private readonly guardians: Repository<Guardian>,
    private readonly school: SchoolService,
    private readonly messaging: MessagingService,
    private readonly audit: AuditService,
  ) {}

  // Every list read is logged, because visits are health records.
  async list(actor: Actor, opts: { status?: string; learnerId?: string; from?: string; to?: string }) {
    if (opts.status && !['open', 'discharged'].includes(opts.status)) throw new BadRequestException('status must be open or discharged');
    if (opts.from && !DATE_RE.test(opts.from)) throw new BadRequestException('from must be a date as YYYY-MM-DD');
    if (opts.to && !DATE_RE.test(opts.to)) throw new BadRequestException('to must be a date as YYYY-MM-DD');
    const where: Record<string, unknown> = { schoolId: actor.schoolId };
    if (opts.status) where.status = opts.status;
    if (opts.learnerId) where.learnerId = opts.learnerId;
    if (opts.from && opts.to) where.visitedOn = Between(opts.from, opts.to);
    else if (opts.from) where.visitedOn = MoreThanOrEqual(opts.from);
    else if (opts.to) where.visitedOn = LessThanOrEqual(opts.to);
    const rows = await this.visits.find({ where: where as never, order: { visitedOn: 'DESC', createdAt: 'DESC' }, take: 300 });
    const [names, classes] = await Promise.all([this.learnersById(actor.schoolId, rows.map((r) => r.learnerId)), this.classNames(actor.schoolId)]);
    await this.audit.record(actor, { action: 'read', table: 'sickbay_visits', recordId: null, newValue: { list: true, rows: rows.length, status: opts.status ?? null } });
    return rows.map((r) => this.view(r, names, classes));
  }

  async getOne(actor: Actor, id: string) {
    const row = await this.visitOf(actor.schoolId, id);
    const [names, classes] = await Promise.all([this.learnersById(actor.schoolId, [row.learnerId]), this.classNames(actor.schoolId)]);
    await this.audit.record(actor, { action: 'read', table: 'sickbay_visits', recordId: id });
    return this.view(row, names, classes);
  }

  async create(actor: Actor, dto: VisitDto) {
    const visitedOn = dto.visitedOn ?? todayIso();
    if (visitedOn > todayIso()) throw new BadRequestException('A visit cannot be recorded for a future date');
    const row = await this.visits.manager.transaction(async (m) => {
      // Locking the learner row stops two front-desk entries opening two visits at once.
      const learner = await m.getRepository(Learner).findOne({ where: { id: dto.learnerId, schoolId: actor.schoolId }, lock: { mode: 'pessimistic_write' } });
      if (!learner) throw new NotFoundException('Learner not found');
      if (learner.status !== 'active') throw new ConflictException('Only an active learner can visit the sick bay');
      const open = await m.getRepository(SickbayVisit).findOne({ where: { schoolId: actor.schoolId, learnerId: learner.id, status: 'open' } });
      if (open) throw new ConflictException('This learner is already in the sick bay. Discharge that visit first.');
      const repo = m.getRepository(SickbayVisit);
      const saved = await repo.save(
        repo.create({
          schoolId: actor.schoolId,
          learnerId: learner.id,
          visitedOn,
          complaint: dto.complaint.trim(),
          temperatureC: dto.temperatureC ?? null,
          treatment: dto.treatment?.trim() || null,
          status: 'open',
          outcome: null,
          dischargedOn: null,
          recordedByUserId: actor.userId,
          recordedByName: actor.name,
        }),
      );
      await this.audit.record(actor, { action: 'create', table: 'sickbay_visits', recordId: saved.id, newValue: { learnerId: learner.id, visitedOn } }, m);
      return saved;
    });
    const [names, classes] = await Promise.all([this.learnersById(actor.schoolId, [row.learnerId]), this.classNames(actor.schoolId)]);
    return this.view(row, names, classes);
  }

  async update(actor: Actor, id: string, dto: UpdateVisitDto) {
    const row = await this.visitOf(actor.schoolId, id);
    const changed: string[] = [];
    if (dto.complaint !== undefined) {
      row.complaint = dto.complaint.trim();
      changed.push('complaint');
    }
    if (dto.temperatureC !== undefined) {
      row.temperatureC = dto.temperatureC;
      changed.push('temperatureC');
    }
    if (dto.treatment !== undefined) {
      row.treatment = dto.treatment.trim() || null;
      changed.push('treatment');
    }
    await this.visits.manager.transaction(async (m) => {
      await m.getRepository(SickbayVisit).save(row);
      // The audit row names the fields that changed. It does not copy health text.
      await this.audit.record(actor, { action: 'update', table: 'sickbay_visits', recordId: id, oldValue: null, newValue: { fields: changed } }, m);
    });
    const [names, classes] = await Promise.all([this.learnersById(actor.schoolId, [row.learnerId]), this.classNames(actor.schoolId)]);
    return this.view(row, names, classes);
  }

  async discharge(actor: Actor, id: string, dto: DischargeDto) {
    const row = await this.visitOf(actor.schoolId, id);
    if (row.status === 'discharged') throw new ConflictException('This visit is already discharged');
    const dischargedOn = dto.dischargedOn ?? todayIso();
    if (dischargedOn > todayIso()) throw new BadRequestException('A discharge cannot be recorded for a future date');
    if (dischargedOn < row.visitedOn) throw new BadRequestException('The discharge date cannot be before the visit date');
    const before = { status: row.status };
    row.status = 'discharged';
    row.outcome = dto.outcome as SickbayOutcome;
    row.dischargedOn = dischargedOn;
    if (dto.treatment?.trim()) row.treatment = [row.treatment, dto.treatment.trim()].filter(Boolean).join('\n');
    await this.visits.manager.transaction(async (m) => {
      await m.getRepository(SickbayVisit).save(row);
      await this.audit.record(actor, { action: 'update', table: 'sickbay_visits', recordId: id, oldValue: before, newValue: { status: 'discharged', outcome: row.outcome, dischargedOn } }, m);
    });
    const [names, classes] = await Promise.all([this.learnersById(actor.schoolId, [row.learnerId]), this.classNames(actor.schoolId)]);
    return this.view(row, names, classes);
  }

  // Texts each parent with SMS consent that the learner visited. The text names no complaint or treatment.
  async notifyGuardians(actor: Actor, id: string): Promise<{ recipients: number }> {
    const row = await this.visitOf(actor.schoolId, id);
    const learner = await this.learner(actor.schoolId, row.learnerId);
    const guardians = await this.guardians.find({ where: { schoolId: actor.schoolId, learnerId: learner.id, receivesSms: true } });
    const withPhone = guardians.filter((g) => !!g.phone);
    if (withPhone.length === 0) throw new BadRequestException('No parent with a phone number and SMS consent is on file for this learner');
    const sentHome = row.outcome === 'sent_home' ? ' and was sent home' : '';
    const body = `Papillon Xule: ${learner.firstName} ${learner.lastName} visited the school sick bay on ${row.visitedOn}${sentHome}. Please contact the school office.`;
    const sent = new Set<string>();
    for (const g of withPhone) {
      const phone = g.phone as string;
      if (sent.has(phone)) continue;
      sent.add(phone);
      await this.messaging.queue(actor.schoolId, {
        to: phone,
        body,
        reference: `sickbay-visit:${row.id}:${phone}`,
        learnerId: learner.id,
        guardianId: g.id,
        createdByUserId: actor.userId,
      });
    }
    await this.audit.record(actor, { action: 'send', table: 'sickbay_visits', recordId: row.id, newValue: { audience: 'parent', recipients: sent.size } });
    return { recipients: sent.size };
  }

  // Shares one visit through the existing share inbox. The sharer's roles see the complaint, so the sharer picks them.
  async shareVisit(actor: Actor, id: string, dto: VisitShareDto) {
    requirePermission(actor, Perm.sickbay.view);
    const row = await this.visitOf(actor.schoolId, id);
    const learner = await this.learner(actor.schoolId, row.learnerId);
    const body = [
      `${learner.firstName} ${learner.lastName} (${learner.admissionNo}) · visit on ${row.visitedOn}`,
      `Complaint: ${row.complaint}`,
      row.temperatureC !== null ? `Temperature: ${Number(row.temperatureC).toFixed(1)} °C` : '',
      row.treatment ? `Treatment: ${row.treatment}` : '',
      row.outcome ? `Outcome: ${OUTCOME_LABEL[row.outcome]}` : 'Still in the sick bay',
    ]
      .filter(Boolean)
      .join('\n')
      .slice(0, 2000);
    return this.messaging.share(actor, { page: 'sickbay', recordId: id, toRoles: dto.toRoles, title: dto.title, body });
  }

  async exportCsv(actor: Actor, from: string, to: string): Promise<string> {
    this.range(from, to);
    const rows = await this.visits.find({ where: { schoolId: actor.schoolId, visitedOn: Between(from, to) }, order: { visitedOn: 'ASC' } });
    const [names, classes] = await Promise.all([this.learnersById(actor.schoolId, rows.map((r) => r.learnerId)), this.classNames(actor.schoolId)]);
    const esc = (v: unknown) => {
      const s = v === null || v === undefined ? '' : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const header = ['visited_on', 'admission_no', 'learner', 'class', 'complaint', 'temperature_c', 'treatment', 'status', 'outcome', 'discharged_on', 'recorded_by'];
    const lines = rows.map((r) => {
      const v = this.view(r, names, classes);
      return [v.visitedOn, v.admissionNo, v.learnerName, v.className, r.complaint, r.temperatureC, r.treatment, r.status, r.outcome, r.dischargedOn, r.recordedByName].map(esc).join(',');
    });
    await this.audit.record(actor, { action: 'generate', table: 'sickbay_visits', recordId: null, newValue: { save: 'csv', from, to, rows: rows.length } });
    return [header.join(','), ...lines].join('\n');
  }

  async registerPdf(actor: Actor, from: string, to: string): Promise<Buffer> {
    this.range(from, to);
    const rows = await this.visits.find({ where: { schoolId: actor.schoolId, visitedOn: Between(from, to) }, order: { visitedOn: 'ASC' } });
    const [names, classes, { name }] = await Promise.all([
      this.learnersById(actor.schoolId, rows.map((r) => r.learnerId)),
      this.classNames(actor.schoolId),
      this.school.getSchool(actor.schoolId),
    ]);
    await this.audit.record(actor, { action: 'generate', table: 'sickbay_visits', recordId: null, newValue: { print: 'register', from, to, rows: rows.length } });
    return renderPdf((doc) => {
      doc.fontSize(16).font('Helvetica-Bold').text(name, { align: 'center' });
      doc.fontSize(12).text(`Sick bay register, ${from} to ${to}`, { align: 'center' });
      doc.moveDown();
      doc.font('Helvetica').fontSize(10);
      if (rows.length === 0) doc.text('No visits in this period.');
      rows.forEach((r, i) => {
        const v = this.view(r, names, classes);
        const outcome = r.outcome ? OUTCOME_LABEL[r.outcome] : 'still in sick bay';
        doc.text(`${i + 1}. ${r.visitedOn}  ${v.learnerName ?? ''} (${v.admissionNo ?? ''})  ${v.className ?? ''}`);
        doc.text(`    ${r.complaint}${r.temperatureC !== null ? `  Temp ${Number(r.temperatureC).toFixed(1)} C` : ''}  Outcome: ${outcome}`);
      });
    });
  }

  // ---- internals ----

  private range(from: string, to: string): void {
    if (!DATE_RE.test(from) || !DATE_RE.test(to) || from > to) throw new BadRequestException('Give a from and to date, with from on or before to');
  }

  private async visitOf(schoolId: string, id: string): Promise<SickbayVisit> {
    const row = await this.visits.findOne({ where: { id, schoolId } });
    if (!row) throw new NotFoundException('Sick bay visit not found');
    return row;
  }

  private async learner(schoolId: string, id: string): Promise<Learner> {
    const row = await this.learners.findOne({ where: { id, schoolId } });
    if (!row) throw new NotFoundException('Learner not found');
    return row;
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

  private view(r: SickbayVisit, names: Map<string, Learner>, classes: Map<string, string>) {
    const l = names.get(r.learnerId);
    return {
      ...r,
      learnerName: l ? `${l.firstName} ${l.lastName}` : null,
      admissionNo: l?.admissionNo ?? null,
      className: l?.classId ? classes.get(l.classId) ?? null : null,
    };
  }
}
