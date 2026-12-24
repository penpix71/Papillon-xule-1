import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AuditService } from '../../common/audit/audit.service';
import { Actor } from '../../common/decorators';
import { renderPdf } from '../../common/pdf';
import { Perm, requirePermission } from '../../common/permissions';
import { todayIso } from '../../common/util';
import { Learner } from '../learners/learner.entities';
import { SchoolClass } from '../school/school.entities';
import { SchoolService } from '../school/school.service';
import { CounsellingNote } from './counselling.entities';
import { CreateNoteDto, UpdateNoteDto } from './dto';

// Counselling notes. Every audit row here is free of note text. Create and change are recorded as a flag only.
// Reads and prints are recorded with the note id and no values.
@Injectable()
export class CounsellingService {
  constructor(
    @InjectRepository(CounsellingNote) private readonly notes: Repository<CounsellingNote>,
    @InjectRepository(Learner) private readonly learners: Repository<Learner>,
    @InjectRepository(SchoolClass) private readonly classes: Repository<SchoolClass>,
    private readonly school: SchoolService,
    private readonly audit: AuditService,
  ) {}

  async list(actor: Actor, learnerId?: string) {
    requirePermission(actor, Perm.counselling.view);
    const where = learnerId ? { schoolId: actor.schoolId, learnerId } : { schoolId: actor.schoolId };
    const rows = await this.notes.find({ where, order: { notedOn: 'DESC', createdAt: 'DESC' }, take: 300 });
    await this.audit.record(actor, { action: 'read', table: 'counselling_notes', recordId: learnerId ?? null });
    return this.views(actor.schoolId, rows);
  }

  async getOne(actor: Actor, id: string) {
    requirePermission(actor, Perm.counselling.view);
    const row = await this.findNote(actor.schoolId, id);
    await this.audit.record(actor, { action: 'read', table: 'counselling_notes', recordId: id });
    return (await this.views(actor.schoolId, [row]))[0];
  }

  async create(actor: Actor, dto: CreateNoteDto) {
    requirePermission(actor, Perm.counselling.edit);
    await this.findLearner(actor.schoolId, dto.learnerId);
    const row = await this.notes.manager.transaction(async (m) => {
      const saved = await m.getRepository(CounsellingNote).save(
        m.getRepository(CounsellingNote).create({
          schoolId: actor.schoolId,
          learnerId: dto.learnerId,
          notedOn: dto.notedOn,
          body: dto.body.trim(),
          authorUserId: actor.userId,
          authorName: actor.name.slice(0, 80),
        }),
      );
      await this.audit.record(actor, { action: 'create', table: 'counselling_notes', recordId: saved.id, newValue: { created: true } }, m);
      return saved;
    });
    return (await this.views(actor.schoolId, [row]))[0];
  }

  async update(actor: Actor, id: string, dto: UpdateNoteDto) {
    requirePermission(actor, Perm.counselling.edit);
    const row = await this.findNote(actor.schoolId, id);
    if (dto.notedOn !== undefined) row.notedOn = dto.notedOn;
    if (dto.body !== undefined) row.body = dto.body.trim();
    await this.notes.manager.transaction(async (m) => {
      await m.getRepository(CounsellingNote).save(row);
      await this.audit.record(actor, { action: 'update', table: 'counselling_notes', recordId: id, newValue: { changed: true } }, m);
    });
    return (await this.views(actor.schoolId, [row]))[0];
  }

  async pdf(actor: Actor, id: string): Promise<Buffer> {
    requirePermission(actor, Perm.counselling.print);
    const row = await this.findNote(actor.schoolId, id);
    const learner = await this.findLearner(actor.schoolId, row.learnerId);
    const cls = learner.classId ? await this.classes.findOne({ where: { id: learner.classId, schoolId: actor.schoolId } }) : null;
    const school = await this.school.getSchool(actor.schoolId);
    await this.audit.record(actor, { action: 'read', table: 'counselling_notes', recordId: id, newValue: { print: true } });

    return renderPdf((doc) => {
      doc.fontSize(16).font('Helvetica-Bold').fillColor('#000').text(school.name, { align: 'center' });
      doc.fontSize(11).font('Helvetica-Bold').text('Counselling note', { align: 'center' });
      doc.fontSize(9).fillColor('#b00020').text('CONFIDENTIAL. For the counsellor and the head teacher only.', { align: 'center' });
      doc.fillColor('#000').moveDown();
      doc.fontSize(11).font('Helvetica-Bold').text(`${learner.firstName} ${learner.lastName}`);
      doc.font('Helvetica').fontSize(10).text(`Admission no: ${learner.admissionNo}    Class: ${cls?.name ?? '—'}`);
      doc.text(`Note date: ${row.notedOn}    Written by: ${row.authorName}`);
      doc.moveDown();
      doc.font('Helvetica').fontSize(10).text(row.body, { width: 495 });
      doc.moveDown();
      doc.fillColor('#555').fontSize(8).text(`Printed ${todayIso()}`);
    });
  }

  private async views(schoolId: string, rows: CounsellingNote[]) {
    if (rows.length === 0) return [];
    const learners = await this.learners.find({ where: { schoolId, id: In(Array.from(new Set(rows.map((r) => r.learnerId)))) } });
    const byId = new Map(learners.map((l) => [l.id, l]));
    return rows.map((r) => {
      const l = byId.get(r.learnerId);
      return { ...r, learnerName: l ? `${l.lastName} ${l.firstName}` : '' };
    });
  }

  private async findNote(schoolId: string, id: string): Promise<CounsellingNote> {
    const row = await this.notes.findOne({ where: { id, schoolId } });
    if (!row) throw new NotFoundException('Counselling note not found');
    return row;
  }

  private async findLearner(schoolId: string, id: string): Promise<Learner> {
    const row = await this.learners.findOne({ where: { id, schoolId } });
    if (!row) throw new NotFoundException('Learner not found');
    return row;
  }
}
