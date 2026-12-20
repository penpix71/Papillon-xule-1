import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditService } from '../../common/audit/audit.service';
import { nextCounter, padNumber } from '../../common/counter';
import { Actor } from '../../common/decorators';
import { Perm, requirePermission } from '../../common/permissions';
import { normalizeUgandaPhone, todayIso, yearOf } from '../../common/util';
import { LearnersService } from '../learners/learners.service';
import { Application, RequiredDocuments } from './application.entity';
import { ApproveApplicationDto, CreateApplicationDto, DocumentsDto, ReasonDto } from './dto';

const OPEN = ['documents_pending', 'ready'];

@Injectable()
export class AdmissionsService {
  constructor(
    @InjectRepository(Application) private readonly apps: Repository<Application>,
    private readonly learners: LearnersService,
    private readonly audit: AuditService,
  ) {}

  async create(actor: Actor, dto: CreateApplicationDto): Promise<Application> {
    requirePermission(actor, Perm.admissions.edit);
    if (!dto.consentGiven) {
      throw new BadRequestException('Parental consent must be recorded before the application is saved');
    }
    const phone = normalizeUgandaPhone(dto.guardianPhone);
    if (!phone) throw new BadRequestException('Guardian phone is required');
    const year = yearOf(todayIso());
    return this.apps.manager.transaction(async (m) => {
      const repo = m.getRepository(Application);
      const seq = await nextCounter(m, actor.schoolId, `app:${year}`);
      const documents: RequiredDocuments = { birth_certificate: false, previous_report: false, passport_photo: false };
      const row = await repo.save(
        repo.create({
          schoolId: actor.schoolId,
          applicationNo: `APP/${year}/${padNumber(seq)}`,
          firstName: dto.firstName,
          lastName: dto.lastName,
          gender: dto.gender,
          dateOfBirth: dto.dateOfBirth ?? null,
          requestedClassId: dto.requestedClassId,
          boarding: dto.boarding ?? false,
          previousSchool: dto.previousSchool ?? null,
          guardianName: dto.guardianName,
          guardianRelationship: dto.guardianRelationship,
          guardianPhone: phone,
          guardianEmail: dto.guardianEmail || null,
          consentGiven: true,
          consentOn: todayIso(),
          documents,
          status: 'documents_pending',
        }),
      );
      await this.audit.record(actor, { action: 'create', table: 'applications', recordId: row.id, newValue: { applicationNo: row.applicationNo } }, m);
      return row;
    });
  }

  list(actor: Actor, status?: string) {
    requirePermission(actor, Perm.admissions.view);
    return this.apps.find({
      where: { schoolId: actor.schoolId, ...(status ? { status: status as Application['status'] } : {}) },
      order: { createdAt: 'DESC' },
      take: 200,
    });
  }

  async getOne(actor: Actor, id: string): Promise<Application> {
    requirePermission(actor, Perm.admissions.view);
    return this.findApp(actor.schoolId, id);
  }

  // Ticking a document moves the application to ready once all required documents are in.
  async setDocuments(actor: Actor, id: string, dto: DocumentsDto): Promise<Application> {
    requirePermission(actor, Perm.admissions.edit);
    const app = await this.findApp(actor.schoolId, id);
    if (!OPEN.includes(app.status)) throw new ConflictException(`This application is ${app.status}`);
    const before = { ...app.documents };
    app.documents = {
      birth_certificate: dto.birthCertificate ?? app.documents.birth_certificate,
      previous_report: dto.previousReport ?? app.documents.previous_report,
      passport_photo: dto.passportPhoto ?? app.documents.passport_photo,
    };
    const complete = Object.values(app.documents).every(Boolean);
    app.status = complete ? 'ready' : 'documents_pending';
    const saved = await this.apps.save(app);
    await this.audit.record(actor, { action: 'update', table: 'applications', recordId: id, oldValue: { documents: before }, newValue: { documents: saved.documents, status: saved.status } });
    return saved;
  }

  // Creates the learner, the guardian and the consent record in one transaction.
  // If any step fails, the application stays open and no learner exists.
  async approve(actor: Actor, id: string, dto: ApproveApplicationDto) {
    requirePermission(actor, Perm.admissions.decide);
    return this.apps.manager.transaction(async (m) => {
      const repo = m.getRepository(Application);
      const app = await repo.findOne({ where: { id, schoolId: actor.schoolId }, lock: { mode: 'pessimistic_write' } });
      if (!app) throw new NotFoundException('Application not found');
      if (app.status !== 'ready') {
        throw new ConflictException(app.status === 'documents_pending' ? 'Required documents are still missing' : `This application is ${app.status}`);
      }
      const learner = await this.learners.enrol(
        actor,
        {
          firstName: app.firstName,
          lastName: app.lastName,
          gender: app.gender,
          dateOfBirth: app.dateOfBirth ?? undefined,
          classId: dto.classId,
          boarding: app.boarding,
          previousSchool: app.previousSchool ?? undefined,
          enrolledOn: dto.enrolledOn,
          consentGiven: true,
          guardians: [
            {
              name: app.guardianName,
              relationship: app.guardianRelationship,
              phone: app.guardianPhone,
              email: app.guardianEmail ?? undefined,
              isPrimary: true,
              receivesSms: true,
            },
          ],
        },
        m,
      );
      app.status = 'approved';
      app.learnerId = learner.id;
      app.decidedByUserId = actor.userId;
      app.decidedAt = new Date();
      const saved = await repo.save(app);
      await this.audit.record(actor, { action: 'approve', table: 'applications', recordId: id, oldValue: { status: 'ready' }, newValue: { status: 'approved', learnerId: learner.id } }, m);
      return { application: saved, learner };
    });
  }

  async reject(actor: Actor, id: string, dto: ReasonDto): Promise<Application> {
    requirePermission(actor, Perm.admissions.decide);
    const app = await this.findApp(actor.schoolId, id);
    if (!OPEN.includes(app.status)) throw new ConflictException(`This application is ${app.status}`);
    app.status = 'rejected';
    app.reason = dto.reason;
    app.decidedByUserId = actor.userId;
    app.decidedAt = new Date();
    const saved = await this.apps.save(app);
    await this.audit.record(actor, { action: 'reject', table: 'applications', recordId: id, oldValue: { status: 'open' }, newValue: { status: 'rejected', reason: dto.reason } });
    return saved;
  }

  // Withdrawing an application that never became a learner. Approved applications stay on record.
  async remove(actor: Actor, id: string): Promise<{ ok: true }> {
    requirePermission(actor, Perm.admissions.delete);
    const app = await this.findApp(actor.schoolId, id);
    if (app.status === 'approved') throw new ConflictException('An approved application cannot be deleted');
    await this.audit.record(actor, { action: 'delete', table: 'applications', recordId: id, oldValue: { applicationNo: app.applicationNo, status: app.status } });
    await this.apps.delete({ id, schoolId: actor.schoolId });
    return { ok: true };
  }

  private async findApp(schoolId: string, id: string): Promise<Application> {
    const app = await this.apps.findOne({ where: { id, schoolId } });
    if (!app) throw new NotFoundException('Application not found');
    return app;
  }
}
