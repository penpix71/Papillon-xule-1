import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AuditService } from '../../common/audit/audit.service';
import { Actor } from '../../common/decorators';
import { renderPdf } from '../../common/pdf';
import { Perm, requirePermission } from '../../common/permissions';
import { todayIso } from '../../common/util';
import { Guardian, Learner } from '../learners/learner.entities';
import { MessagingService } from '../messaging/messaging.service';
import { SchoolClass } from '../school/school.entities';
import { SchoolService } from '../school/school.service';
import { ACTION_TYPES, DisciplineAction, DisciplineIncident, INCIDENT_TYPES } from './discipline.entities';
import { CreateIncidentDto, DecideDto, UpdateIncidentDto, VoidDto } from './dto';

// Behaviour incidents per learner. Decisions need discipline.decide. A void keeps the record with its reason.
@Injectable()
export class DisciplineService {
  constructor(
    @InjectRepository(DisciplineIncident) private readonly incidents: Repository<DisciplineIncident>,
    @InjectRepository(DisciplineAction) private readonly actions: Repository<DisciplineAction>,
    @InjectRepository(Learner) private readonly learners: Repository<Learner>,
    @InjectRepository(Guardian) private readonly guardians: Repository<Guardian>,
    @InjectRepository(SchoolClass) private readonly classes: Repository<SchoolClass>,
    private readonly school: SchoolService,
    private readonly messaging: MessagingService,
    private readonly audit: AuditService,
  ) {}

  options(actor: Actor) {
    requirePermission(actor, Perm.discipline.view);
    return {
      incidentTypes: Object.entries(INCIDENT_TYPES).map(([value, label]) => ({ value, label })),
      actionTypes: Object.entries(ACTION_TYPES).map(([value, label]) => ({ value, label })),
    };
  }

  async list(actor: Actor, learnerId?: string) {
    requirePermission(actor, Perm.discipline.view);
    const where = learnerId ? { schoolId: actor.schoolId, learnerId } : { schoolId: actor.schoolId };
    const rows = await this.incidents.find({ where, order: { occurredOn: 'DESC', createdAt: 'DESC' }, take: learnerId ? 500 : 200 });
    // Incident descriptions are about a minor's conduct, so each read is logged. The log holds no description text.
    await this.audit.record(actor, { action: 'read', table: 'discipline_incidents', recordId: learnerId ?? null, newValue: { list: true, count: rows.length } });
    return this.views(actor.schoolId, rows);
  }

  async create(actor: Actor, dto: CreateIncidentDto) {
    requirePermission(actor, Perm.discipline.edit);
    await this.findLearner(actor.schoolId, dto.learnerId);
    const row = await this.incidents.manager.transaction(async (m) => {
      const saved = await m.getRepository(DisciplineIncident).save(
        m.getRepository(DisciplineIncident).create({
          schoolId: actor.schoolId,
          learnerId: dto.learnerId,
          occurredOn: dto.occurredOn,
          type: dto.type,
          description: dto.description.trim(),
          reportedByName: actor.name.slice(0, 80),
          reportedByUserId: actor.userId,
          status: 'open',
          voidedAt: null,
          voidedByUserId: null,
          voidedByName: null,
          voidReason: null,
        }),
      );
      await this.audit.record(actor, { action: 'create', table: 'discipline_incidents', recordId: saved.id, newValue: { learnerId: dto.learnerId, type: dto.type, occurredOn: dto.occurredOn } }, m);
      return saved;
    });
    return (await this.views(actor.schoolId, [row]))[0];
  }

  async update(actor: Actor, id: string, dto: UpdateIncidentDto) {
    requirePermission(actor, Perm.discipline.edit);
    const row = await this.findIncident(actor.schoolId, id);
    if (row.status === 'voided') throw new ConflictException('A voided incident cannot be changed');
    const before = { occurredOn: row.occurredOn, type: row.type };
    if (dto.occurredOn !== undefined) row.occurredOn = dto.occurredOn;
    if (dto.type !== undefined) row.type = dto.type;
    if (dto.description !== undefined) row.description = dto.description.trim();
    await this.incidents.manager.transaction(async (m) => {
      await m.getRepository(DisciplineIncident).save(row);
      await this.audit.record(
        actor,
        {
          action: 'update',
          table: 'discipline_incidents',
          recordId: id,
          oldValue: before,
          newValue: { occurredOn: row.occurredOn, type: row.type, descriptionChanged: dto.description !== undefined },
        },
        m,
      );
    });
    return (await this.views(actor.schoolId, [row]))[0];
  }

  // Only holders of discipline.decide reach this (head teacher and DOS, by RESTRICTED).
  async decide(actor: Actor, incidentId: string, dto: DecideDto) {
    requirePermission(actor, Perm.discipline.decide);
    const row = await this.findIncident(actor.schoolId, incidentId);
    if (row.status === 'voided') throw new ConflictException('A voided incident cannot be decided');
    const decidedOn = dto.decidedOn ?? todayIso();
    const action = await this.incidents.manager.transaction(async (m) => {
      const saved = await m.getRepository(DisciplineAction).save(
        m.getRepository(DisciplineAction).create({
          schoolId: actor.schoolId,
          incidentId,
          learnerId: row.learnerId,
          actionType: dto.actionType,
          decidedOn,
          notes: dto.notes?.trim() || null,
          decidedByUserId: actor.userId,
          decidedByName: actor.name.slice(0, 80),
        }),
      );
      if (row.status === 'open') {
        await m.getRepository(DisciplineIncident).update({ id: incidentId, schoolId: actor.schoolId }, { status: 'actioned' });
      }
      await this.audit.record(actor, { action: 'create', table: 'discipline_actions', recordId: saved.id, newValue: { incidentId, actionType: dto.actionType, decidedOn } }, m);
      return saved;
    });
    return { ...action, actionLabel: ACTION_TYPES[action.actionType] ?? action.actionType };
  }

  // Queues one text per parent phone through the messaging outbox. The reference makes a repeated call send nothing new.
  async notifyParent(actor: Actor, incidentId: string): Promise<{ recipients: number }> {
    requirePermission(actor, Perm.discipline.message);
    const row = await this.findIncident(actor.schoolId, incidentId);
    if (row.status === 'voided') throw new ConflictException('A voided incident is not sent to parents');
    const learner = await this.findLearner(actor.schoolId, row.learnerId);
    const guardians = await this.guardians.find({ where: { schoolId: actor.schoolId, learnerId: learner.id, receivesSms: true } });
    const withPhone = guardians.filter((g) => !!g.phone);
    if (withPhone.length === 0) throw new BadRequestException('No parent with a phone number and SMS consent is on file for this learner');

    // The text names the matter only. The incident description is not sent by SMS.
    const body = `Papillon Xule: the school has recorded a disciplinary matter concerning ${learner.firstName} ${learner.lastName}. Please contact the school office.`;
    const sent = new Set<string>();
    for (const g of withPhone) {
      const phone = g.phone as string;
      // Siblings share a phone. Each number gets one text.
      if (sent.has(phone)) continue;
      sent.add(phone);
      await this.messaging.queue(actor.schoolId, {
        to: phone,
        body,
        reference: `discipline:${row.id}:${phone}`,
        learnerId: learner.id,
        guardianId: g.id,
        createdByUserId: actor.userId,
      });
    }
    await this.audit.record(actor, { action: 'send', table: 'discipline_incidents', recordId: row.id, newValue: { audience: 'parent', recipients: sent.size } });
    return { recipients: sent.size };
  }

  // Soft delete only. The incident stays on the record, marked voided with the reason.
  async voidIncident(actor: Actor, id: string, dto: VoidDto) {
    requirePermission(actor, Perm.discipline.delete);
    const row = await this.findIncident(actor.schoolId, id);
    if (row.status === 'voided') throw new ConflictException('This incident is already voided');
    const previous = row.status;
    row.status = 'voided';
    row.voidedAt = new Date();
    row.voidedByUserId = actor.userId;
    row.voidedByName = actor.name.slice(0, 80);
    row.voidReason = dto.reason.trim();
    await this.incidents.manager.transaction(async (m) => {
      await m.getRepository(DisciplineIncident).save(row);
      await this.audit.record(actor, { action: 'delete', table: 'discipline_incidents', recordId: id, oldValue: { status: previous }, newValue: { status: 'voided', reason: row.voidReason } }, m);
    });
    return { ok: true, id };
  }

  // The learner's whole discipline record, voided incidents included and marked as such.
  async recordPdf(actor: Actor, learnerId: string): Promise<Buffer> {
    requirePermission(actor, Perm.discipline.print);
    const learner = await this.findLearner(actor.schoolId, learnerId);
    const cls = learner.classId ? await this.classes.findOne({ where: { id: learner.classId, schoolId: actor.schoolId } }) : null;
    const school = await this.school.getSchool(actor.schoolId);
    const rows = await this.incidents.find({ where: { schoolId: actor.schoolId, learnerId }, order: { occurredOn: 'ASC', createdAt: 'ASC' } });
    const views = await this.views(actor.schoolId, rows);
    await this.audit.record(actor, { action: 'read', table: 'discipline_incidents', recordId: learnerId, newValue: { print: true, incidents: rows.length } });

    return renderPdf((doc) => {
      doc.fontSize(16).font('Helvetica-Bold').text(school.name, { align: 'center' });
      doc.fontSize(11).font('Helvetica-Bold').text('Learner discipline record', { align: 'center' });
      doc.moveDown();
      doc.fontSize(11).font('Helvetica-Bold').text(`${learner.firstName} ${learner.lastName}`);
      doc.font('Helvetica').fontSize(10).text(`Admission no: ${learner.admissionNo}    Class: ${cls?.name ?? '—'}`);
      doc.moveDown();
      if (views.length === 0) doc.font('Helvetica').fontSize(10).text('No incidents recorded.');
      for (const v of views) {
        if (doc.y > doc.page.maxY() - 120) doc.addPage();
        doc.fillColor('#000').font('Helvetica-Bold').fontSize(10).text(`${v.occurredOn}   ${v.typeLabel}${v.status === 'voided' ? '   (VOIDED)' : ''}`);
        doc.font('Helvetica').fontSize(10).text(v.description, { width: 495 });
        doc.fontSize(9).fillColor('#555').text(`Reported by ${v.reportedByName}`, { width: 495 });
        if (v.status === 'voided') {
          doc.text(`Voided on ${v.voidedAt ? v.voidedAt.toISOString().slice(0, 10) : ''} by ${v.voidedByName ?? ''}. Reason: ${v.voidReason ?? ''}`, { width: 495 });
        }
        for (const a of v.actions) {
          doc.fillColor('#000').fontSize(9).text(`Decision ${a.decidedOn}: ${a.actionLabel}${a.notes ? ` - ${a.notes}` : ''} (${a.decidedByName})`, { width: 495 });
        }
        doc.fillColor('#000').moveDown(0.8);
      }
      doc.fillColor('#555').fontSize(8).text(`Printed ${todayIso()}`);
    });
  }

  // Attaches the learner's name, the type label and the decisions to each incident.
  private async views(schoolId: string, rows: DisciplineIncident[]) {
    if (rows.length === 0) return [];
    const learnerIds = Array.from(new Set(rows.map((r) => r.learnerId)));
    const [learners, acts] = await Promise.all([
      this.learners.find({ where: { schoolId, id: In(learnerIds) } }),
      this.actions.find({ where: { schoolId, incidentId: In(rows.map((r) => r.id)) }, order: { createdAt: 'ASC' } }),
    ]);
    const learnerById = new Map(learners.map((l) => [l.id, l]));
    const actionsBy = new Map<string, DisciplineAction[]>();
    for (const a of acts) actionsBy.set(a.incidentId, [...(actionsBy.get(a.incidentId) ?? []), a]);
    return rows.map((r) => {
      const l = learnerById.get(r.learnerId);
      return {
        ...r,
        learnerName: l ? `${l.lastName} ${l.firstName}` : '',
        typeLabel: INCIDENT_TYPES[r.type] ?? r.type,
        actions: (actionsBy.get(r.id) ?? []).map((a) => ({ ...a, actionLabel: ACTION_TYPES[a.actionType] ?? a.actionType })),
      };
    });
  }

  private async findIncident(schoolId: string, id: string): Promise<DisciplineIncident> {
    const row = await this.incidents.findOne({ where: { id, schoolId } });
    if (!row) throw new NotFoundException('Incident not found');
    return row;
  }

  private async findLearner(schoolId: string, id: string): Promise<Learner> {
    const row = await this.learners.findOne({ where: { id, schoolId } });
    if (!row) throw new NotFoundException('Learner not found');
    return row;
  }
}
