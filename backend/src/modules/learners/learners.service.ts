import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { AuditService } from '../../common/audit/audit.service';
import { Actor } from '../../common/decorators';
import { nextCounter, padNumber } from '../../common/counter';
import { Perm, requirePermission } from '../../common/permissions';
import { normalizeUgandaPhone, paginate, todayIso, yearOf } from '../../common/util';
import { SchoolService } from '../school/school.service';
import { Guardian, Learner, LearnerMedical, ParentConsent } from './learner.entities';
import { AddGuardianDto, CreateLearnerDto, GuardianInputDto, MedicalDto, UpdateGuardianDto, UpdateLearnerDto } from './dto';

export interface ListLearnersOpts {
  classId?: string;
  q?: string;
  status?: string;
  page?: number;
  pageSize?: number;
}

@Injectable()
export class LearnersService {
  constructor(
    @InjectRepository(Learner) private readonly learners: Repository<Learner>,
    @InjectRepository(Guardian) private readonly guardians: Repository<Guardian>,
    @InjectRepository(LearnerMedical) private readonly medical: Repository<LearnerMedical>,
    @InjectRepository(ParentConsent) private readonly consents: Repository<ParentConsent>,
    private readonly school: SchoolService,
    private readonly audit: AuditService,
  ) {}

  async list(actor: Actor, opts: ListLearnersOpts) {
    const { skip, take, page, pageSize } = paginate(opts.page, opts.pageSize);
    const qb = this.learners.createQueryBuilder('l').where('l.schoolId = :schoolId', { schoolId: actor.schoolId });
    if (opts.classId) qb.andWhere('l.classId = :classId', { classId: opts.classId });
    if (opts.status) qb.andWhere('l.status = :status', { status: opts.status });
    if (opts.q) {
      qb.andWhere('(l.firstName ILIKE :q OR l.lastName ILIKE :q OR l.admissionNo ILIKE :q)', { q: `%${opts.q}%` });
    }
    const [rows, total] = await qb.orderBy('l.lastName', 'ASC').addOrderBy('l.firstName', 'ASC').skip(skip).take(take).getManyAndCount();
    const classNames = await this.classNameMap(actor.schoolId);
    return {
      items: rows.map((l) => this.view(l, classNames)),
      total,
      page,
      pageSize,
    };
  }

  async getOne(actor: Actor, id: string) {
    const learner = await this.findLearner(actor.schoolId, id);
    const guardians = await this.guardians.find({ where: { schoolId: actor.schoolId, learnerId: id }, order: { isPrimary: 'DESC', name: 'ASC' } });
    const classNames = await this.classNameMap(actor.schoolId);
    // A learner's profile holds personal details and guardians' contacts, so each look is logged.
    await this.audit.record(actor, { action: 'read', table: 'learners', recordId: id });
    return { ...this.view(learner, classNames), guardians };
  }

  // Creates the learner, the guardians and the consent record in one go. Used by admissions too.
  async enrol(actor: Actor, dto: CreateLearnerDto, manager?: EntityManager): Promise<Learner> {
    requirePermission(actor, Perm.learners.edit);
    if (!dto.consentGiven) {
      throw new BadRequestException('Parent consent must be recorded before a learner is enrolled');
    }
    const m = manager ?? this.learners.manager;
    await this.school.getClass(actor.schoolId, dto.classId);

    const enrolledOn = dto.enrolledOn ?? todayIso();
    const year = yearOf(enrolledOn);
    const seq = await nextCounter(m, actor.schoolId, `adm:${year}`);
    const admissionNo = `ADM ${year}/${padNumber(seq)}`;

    const learner = await m.getRepository(Learner).save(
      m.getRepository(Learner).create({
        schoolId: actor.schoolId,
        admissionNo,
        firstName: dto.firstName,
        lastName: dto.lastName,
        otherNames: dto.otherNames ?? null,
        gender: dto.gender,
        dateOfBirth: dto.dateOfBirth ?? null,
        classId: dto.classId,
        boarding: dto.boarding ?? false,
        status: 'active',
        previousSchool: dto.previousSchool ?? null,
        enrolledOn,
      }),
    );

    const guardianRows = this.normaliseGuardians(dto.guardians);
    const savedGuardians: Guardian[] = [];
    for (const g of guardianRows) {
      savedGuardians.push(
        await m.getRepository(Guardian).save(
          m.getRepository(Guardian).create({ schoolId: actor.schoolId, learnerId: learner.id, ...g }),
        ),
      );
    }
    const primary = savedGuardians.find((g) => g.isPrimary) ?? savedGuardians[0];

    await m.getRepository(ParentConsent).save(
      m.getRepository(ParentConsent).create({
        schoolId: actor.schoolId,
        learnerId: learner.id,
        guardianId: primary.id,
        consentType: 'data_processing',
        consentedOn: enrolledOn,
        recordedByUserId: actor.userId,
        recordedByName: actor.name,
      }),
    );

    await this.audit.record(
      actor,
      { action: 'create', table: 'learners', recordId: learner.id, newValue: { admissionNo, firstName: dto.firstName, lastName: dto.lastName, classId: dto.classId, guardians: savedGuardians.length } },
      m,
    );
    return learner;
  }

  async update(actor: Actor, id: string, dto: UpdateLearnerDto) {
    requirePermission(actor, Perm.learners.edit);
    const learner = await this.findLearner(actor.schoolId, id);
    const before = { firstName: learner.firstName, lastName: learner.lastName, otherNames: learner.otherNames, dateOfBirth: learner.dateOfBirth, boarding: learner.boarding, previousSchool: learner.previousSchool };
    if (dto.firstName !== undefined) learner.firstName = dto.firstName;
    if (dto.lastName !== undefined) learner.lastName = dto.lastName;
    if (dto.otherNames !== undefined) learner.otherNames = dto.otherNames || null;
    if (dto.dateOfBirth !== undefined) learner.dateOfBirth = dto.dateOfBirth || null;
    if (dto.boarding !== undefined) learner.boarding = dto.boarding;
    if (dto.previousSchool !== undefined) learner.previousSchool = dto.previousSchool || null;
    const saved = await this.learners.save(learner);
    await this.audit.record(actor, { action: 'update', table: 'learners', recordId: id, oldValue: before, newValue: dto });
    return this.getOne(actor, saved.id);
  }

  async transfer(actor: Actor, id: string, classId: string) {
    requirePermission(actor, Perm.learners.edit);
    const learner = await this.findLearner(actor.schoolId, id);
    await this.school.getClass(actor.schoolId, classId);
    const before = learner.classId;
    learner.classId = classId;
    await this.learners.save(learner);
    await this.audit.record(actor, { action: 'update', table: 'learners', recordId: id, oldValue: { classId: before }, newValue: { classId } });
    return this.getOne(actor, id);
  }

  async setStatus(actor: Actor, id: string, status: string) {
    requirePermission(actor, Perm.learners.edit);
    const learner = await this.findLearner(actor.schoolId, id);
    const before = learner.status;
    learner.status = status;
    await this.learners.save(learner);
    await this.audit.record(actor, { action: 'update', table: 'learners', recordId: id, oldValue: { status: before }, newValue: { status } });
    return this.getOne(actor, id);
  }

  async addGuardian(actor: Actor, learnerId: string, dto: AddGuardianDto) {
    requirePermission(actor, Perm.learners.edit);
    await this.findLearner(actor.schoolId, learnerId);
    // A new guardian is primary only when asked, or when the learner has no guardian yet. Otherwise the current primary stays.
    const existing = await this.guardians.count({ where: { schoolId: actor.schoolId, learnerId } });
    const isPrimary = dto.isPrimary === true || existing === 0;
    if (isPrimary) await this.clearPrimary(actor.schoolId, learnerId);
    const row = await this.guardians.save(
      this.guardians.create({
        schoolId: actor.schoolId,
        learnerId,
        name: dto.name,
        relationship: dto.relationship,
        phone: normalizeUgandaPhone(dto.phone),
        email: dto.email || null,
        isPrimary,
        receivesSms: dto.receivesSms ?? true,
      }),
    );
    await this.audit.record(actor, { action: 'create', table: 'guardians', recordId: row.id, newValue: { learnerId, name: row.name, relationship: row.relationship } });
    return row;
  }

  async updateGuardian(actor: Actor, learnerId: string, guardianId: string, dto: UpdateGuardianDto) {
    requirePermission(actor, Perm.learners.edit);
    const row = await this.guardians.findOne({ where: { id: guardianId, learnerId, schoolId: actor.schoolId } });
    if (!row) throw new NotFoundException('Guardian not found');
    const before = { phone: row.phone, email: row.email, isPrimary: row.isPrimary, receivesSms: row.receivesSms };
    if (dto.phone !== undefined) row.phone = normalizeUgandaPhone(dto.phone);
    if (dto.email !== undefined) row.email = dto.email || null;
    if (dto.receivesSms !== undefined) row.receivesSms = dto.receivesSms;
    if (dto.isPrimary !== undefined) {
      // A learner always has one primary guardian. Mark another guardian first instead of un-marking this one.
      if (!dto.isPrimary && row.isPrimary) throw new BadRequestException('Mark another guardian as primary instead.');
      if (dto.isPrimary) await this.clearPrimary(actor.schoolId, learnerId);
      row.isPrimary = dto.isPrimary;
    }
    const saved = await this.guardians.save(row);
    await this.audit.record(actor, { action: 'update', table: 'guardians', recordId: guardianId, oldValue: before, newValue: { phone: saved.phone, email: saved.email, isPrimary: saved.isPrimary, receivesSms: saved.receivesSms } });
    return saved;
  }

  // Health data. Reads are logged, so every look at a learner's medical record leaves a trace.
  async getMedical(actor: Actor, learnerId: string) {
    requirePermission(actor, Perm.medical.view);
    await this.findLearner(actor.schoolId, learnerId);
    const row = await this.medical.findOne({ where: { learnerId, schoolId: actor.schoolId } });
    await this.audit.record(actor, { action: 'read', table: 'learner_medical', recordId: learnerId });
    return row ?? { learnerId, bloodGroup: null, allergies: null, conditions: null, medication: null, emergencyContactName: null, emergencyContactPhone: null, notes: null };
  }

  async putMedical(actor: Actor, learnerId: string, dto: MedicalDto) {
    requirePermission(actor, Perm.medical.edit);
    await this.findLearner(actor.schoolId, learnerId);
    let row = await this.medical.findOne({ where: { learnerId, schoolId: actor.schoolId } });
    const before = row ? { ...row } : null;
    if (!row) row = this.medical.create({ schoolId: actor.schoolId, learnerId });
    Object.assign(row, {
      bloodGroup: dto.bloodGroup ?? row.bloodGroup,
      allergies: dto.allergies ?? row.allergies,
      conditions: dto.conditions ?? row.conditions,
      medication: dto.medication ?? row.medication,
      emergencyContactName: dto.emergencyContactName ?? row.emergencyContactName,
      emergencyContactPhone: dto.emergencyContactPhone ? normalizeUgandaPhone(dto.emergencyContactPhone) : row.emergencyContactPhone,
      notes: dto.notes ?? row.notes,
    });
    const saved = await this.medical.save(row);
    await this.audit.record(actor, { action: 'update', table: 'learner_medical', recordId: learnerId, oldValue: before ? { hadRecord: true } : null, newValue: { updated: true } });
    return saved;
  }

  // Save as CSV. Needs learners.save. The export is logged, because it leaves the system.
  async exportCsv(actor: Actor): Promise<string> {
    requirePermission(actor, Perm.learners.save);
    const rows = await this.learners.find({ where: { schoolId: actor.schoolId }, order: { lastName: 'ASC', firstName: 'ASC' } });
    const names = await this.classNameMap(actor.schoolId);
    const esc = (v: unknown) => {
      const s = v === null || v === undefined ? '' : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const header = ['admission_no', 'first_name', 'last_name', 'gender', 'class', 'status', 'boarding', 'enrolled_on'];
    const lines = rows.map((r) =>
      [r.admissionNo, r.firstName, r.lastName, r.gender, r.classId ? names.get(r.classId) ?? '' : '', r.status, r.boarding ? 'boarding' : 'day', r.enrolledOn]
        .map(esc)
        .join(','),
    );
    await this.audit.record(actor, { action: 'read', table: 'learners', recordId: null, newValue: { export: 'csv', rows: rows.length } });
    return [header.join(','), ...lines].join('\n');
  }

  async findLearner(schoolId: string, id: string): Promise<Learner> {
    const row = await this.learners.findOne({ where: { id, schoolId } });
    if (!row) throw new NotFoundException('Learner not found');
    return row;
  }

  async classNameMap(schoolId: string): Promise<Map<string, string>> {
    const classes = await this.school.listClasses(schoolId);
    return new Map(classes.map((c) => [c.id, c.name]));
  }

  private view(l: Learner, classNames: Map<string, string>) {
    return { ...l, className: l.classId ? classNames.get(l.classId) ?? null : null };
  }

  private async clearPrimary(schoolId: string, learnerId: string) {
    await this.guardians.update({ schoolId, learnerId }, { isPrimary: false });
  }

  // Phones become +256 numbers. Exactly one guardian is primary. The first one is used if none is marked.
  private normaliseGuardians(input: GuardianInputDto[]) {
    const rows = input.map((g) => ({
      name: g.name,
      relationship: g.relationship,
      phone: normalizeUgandaPhone(g.phone),
      email: g.email || null,
      isPrimary: g.isPrimary ?? false,
      receivesSms: g.receivesSms ?? true,
    }));
    const marked = rows.filter((r) => r.isPrimary);
    if (marked.length === 0) rows[0].isPrimary = true;
    if (marked.length > 1) marked.slice(1).forEach((r) => (r.isPrimary = false));
    return rows;
  }
}
