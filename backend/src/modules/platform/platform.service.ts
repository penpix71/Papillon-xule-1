import { ConflictException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcryptjs';
import { In, Repository } from 'typeorm';
import { AuditService } from '../../common/audit/audit.service';
import { Actor } from '../../common/decorators';
import { config } from '../../config';
import { DEFAULT_GRADE_BANDS, normalizeUgandaPhone } from '../../common/util';
import { FailureLimiter, LOGIN_WINDOW_MS, tooManyAttempts } from '../../common/rate-limit';
import { BillingService } from '../billing/billing.service';
import { GraceDto, SubscriptionPaymentDto, SubscriptionTermsDto } from '../billing/billing.dto';
import { School, SchoolSettings } from '../school/school.entities';
import { RoleAssignment, User } from '../users/user.entities';
import { PlatformAdmin, SupportNote } from './platform.entities';
import { CreateSchoolDto, PlatformLoginDto, SupportNoteDto, UpdateSchoolDto } from './platform.dto';
import { handoverMessage, receiptPrefixFor, signupCodeCandidate, temporaryPassword } from './handover';

const APPLICATION_ADMIN = 'Application admin';

// The application admin's actions are audited against the school they change.
function platformActor(adminId: string, schoolId: string, ip: string | null): Actor {
  return { userId: adminId, schoolId, name: APPLICATION_ADMIN, roles: [], permissions: [], ip };
}

// Sets a settings value, or removes it when the value is empty.
function setOrClear(settings: SchoolSettings, key: 'address' | 'phone', value: string | null | undefined): void {
  const clean = value?.trim();
  if (clean) settings[key] = clean;
  else delete settings[key];
}

@Injectable()
export class PlatformService {
  // Failed application-admin sign-ins are counted per email. Too many in 15 minutes block further tries until the window passes.
  private readonly loginLimiter = new FailureLimiter(10, LOGIN_WINDOW_MS);

  constructor(
    @InjectRepository(PlatformAdmin) private readonly admins: Repository<PlatformAdmin>,
    @InjectRepository(School) private readonly schools: Repository<School>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(SupportNote) private readonly notes: Repository<SupportNote>,
    private readonly jwt: JwtService,
    private readonly audit: AuditService,
    private readonly billing: BillingService,
  ) {}

  async login(dto: PlatformLoginDto) {
    const key = dto.email.trim().toLowerCase();
    if (this.loginLimiter.isBlocked(key)) throw tooManyAttempts();
    const admin = await this.admins.findOne({ where: { email: key } });
    const ok = admin ? await bcrypt.compare(dto.password, admin.passwordHash) : false;
    if (!admin || !ok) {
      this.loginLimiter.recordFailure(key);
      throw new UnauthorizedException('Email or password is not right');
    }
    this.loginLimiter.clear(key);
    const token = await this.jwt.signAsync({ sub: admin.id, name: admin.name, platform: true });
    return { token, admin: { name: admin.name, email: admin.email } };
  }

  async me(adminId: string) {
    const admin = await this.admins.findOneOrFail({ where: { id: adminId } });
    return { name: admin.name, email: admin.email };
  }

  // Every school, newest first, with its first admin account and where its subscription stands.
  async listSchools() {
    const schools = await this.schools.find({ order: { createdAt: 'DESC' } });
    const adminIds = schools.map((s) => s.settings?.primaryAdminId).filter((id): id is string => !!id);
    const admins = adminIds.length ? await this.users.find({ where: { id: In(adminIds) } }) : [];
    const byId = new Map(admins.map((u) => [u.id, u]));
    return Promise.all(
      schools.map(async (s) => {
        const admin = byId.get(s.settings?.primaryAdminId ?? '');
        const status = await this.billing.status(s.id);
        return {
          id: s.id,
          name: s.name,
          createdAt: s.createdAt,
          signupCode: s.settings?.signupCode ?? null,
          admin: admin
            ? { name: admin.fullName, email: admin.email, phone: admin.phone, mustChangePassword: admin.mustChangePassword }
            : null,
          billing: {
            state: status.state,
            balance: status.balance,
            graceEnds: status.graceEnds,
            daysLeft: status.daysLeft,
            planAmount: status.planAmount,
            cycleMonths: status.cycleMonths,
          },
        };
      }),
    );
  }

  // Registers a school, its sign-up code, its head teacher account with a temporary password, and its subscription.
  // The school and its account are written in one transaction, so a failure leaves no half-made school behind.
  async createSchool(adminId: string, dto: CreateSchoolDto, ip: string | null) {
    const name = dto.schoolName.trim().replace(/\s+/g, ' ');
    const adminName = dto.adminName.trim();
    const adminEmail = dto.adminEmail.trim().toLowerCase();
    const adminPhone = normalizeUgandaPhone(dto.adminPhone ?? null);

    const sameName = await this.schools.createQueryBuilder('s').where('lower(s.name) = lower(:name)', { name }).getOne();
    if (sameName) throw new ConflictException('A school with that name is already registered.');
    if (await this.users.findOne({ where: { email: adminEmail } })) {
      throw new ConflictException('That email already has an account. Use a different email for the school admin.');
    }

    const password = temporaryPassword();
    const passwordHash = await bcrypt.hash(password, 10);
    const signupCode = await this.freeSignupCode();

    const created = await this.schools.manager.transaction(async (m) => {
      const school = await m.getRepository(School).save(
        m.getRepository(School).create({
          name,
          emisNumber: dto.emisNumber?.trim() || null,
          settings: {
            ...(dto.address?.trim() ? { address: dto.address.trim() } : {}),
            ...(dto.schoolPhone?.trim() ? { phone: dto.schoolPhone.trim() } : {}),
            headTeacherName: adminName,
            receiptPrefix: receiptPrefixFor(name),
            signupCode,
            gradeBands: DEFAULT_GRADE_BANDS,
          },
        }),
      );
      const user = await m.getRepository(User).save(
        m.getRepository(User).create({
          schoolId: school.id,
          email: adminEmail,
          fullName: adminName,
          phone: adminPhone,
          passwordHash,
          status: 'active',
          mustChangePassword: true,
        }),
      );
      await m.getRepository(RoleAssignment).save(
        m.getRepository(RoleAssignment).create({ schoolId: school.id, userId: user.id, roleCode: 'head_teacher' }),
      );
      school.settings = { ...school.settings, primaryAdminId: user.id };
      await m.getRepository(School).save(school);
      await this.audit.record(
        { userId: adminId, schoolId: school.id, name: APPLICATION_ADMIN, roles: [], permissions: [], ip },
        { action: 'create', table: 'schools', recordId: school.id, newValue: { name, adminEmail, roles: ['head_teacher'] } },
        m,
      );
      await this.billing.writeTerms(m, school.id, platformActor(adminId, school.id, ip), dto);
      return { school, user };
    });

    return {
      school: { id: created.school.id, name, signupCode },
      admin: { name: adminName, email: adminEmail, phone: adminPhone },
      handover: this.handover(name, adminName, adminEmail, password, signupCode, adminPhone),
    };
  }

  // Everything the application admin needs when a school gets in touch.
  async schoolDetail(schoolId: string) {
    const school = await this.requireSchool(schoolId);
    const adminId = school.settings?.primaryAdminId;
    const admin = adminId ? await this.users.findOne({ where: { id: adminId, schoolId } }) : null;
    const userCount = await this.users.count({ where: { schoolId } });
    const billing = await this.billing.adminView(schoolId);
    const notes = await this.notes.find({ where: { schoolId }, order: { createdAt: 'DESC' }, take: 50 });
    const activity = await this.audit.list(schoolId, { limit: 40 });
    return {
      school: {
        id: school.id,
        name: school.name,
        emisNumber: school.emisNumber,
        createdAt: school.createdAt,
        address: school.settings?.address ?? null,
        phone: school.settings?.phone ?? null,
        headTeacherName: school.settings?.headTeacherName ?? null,
        signupCode: school.settings?.signupCode ?? null,
      },
      admin: admin
        ? { name: admin.fullName, email: admin.email, phone: admin.phone, mustChangePassword: admin.mustChangePassword }
        : null,
      userCount,
      billing,
      notes: notes.map((n) => ({ id: n.id, body: n.body, authorName: n.authorName, createdAt: n.createdAt })),
      // Actions and times only. The values changed are not shown here.
      activity: activity.map((a) => ({ id: a.id, action: a.action, table: a.tableName, at: a.createdAt })),
    };
  }

  // Corrects a school's details. Fields that are not sent stay as they are; a field sent as null is cleared.
  async updateSchool(adminId: string, schoolId: string, dto: UpdateSchoolDto, ip: string | null) {
    const school = await this.requireSchool(schoolId);
    const before = {
      name: school.name,
      emisNumber: school.emisNumber,
      address: school.settings?.address ?? null,
      phone: school.settings?.phone ?? null,
    };
    if (dto.schoolName !== undefined) {
      const name = dto.schoolName.trim().replace(/\s+/g, ' ');
      const clash = await this.schools
        .createQueryBuilder('s')
        .where('lower(s.name) = lower(:name)', { name })
        .andWhere('s.id <> :id', { id: schoolId })
        .getOne();
      if (clash) throw new ConflictException('A school with that name is already registered.');
      school.name = name;
    }
    if (dto.emisNumber !== undefined) school.emisNumber = dto.emisNumber?.trim() || null;
    const settings: SchoolSettings = { ...(school.settings ?? {}) };
    if (dto.address !== undefined) setOrClear(settings, 'address', dto.address);
    if (dto.schoolPhone !== undefined) setOrClear(settings, 'phone', dto.schoolPhone);
    school.settings = settings;
    await this.schools.save(school);
    await this.audit.record(platformActor(adminId, schoolId, ip), {
      action: 'update',
      table: 'schools',
      recordId: schoolId,
      oldValue: before,
      newValue: { name: school.name, emisNumber: school.emisNumber, address: settings.address ?? null, phone: settings.phone ?? null },
    });
    return this.schoolDetail(schoolId);
  }

  setSubscription(adminId: string, schoolId: string, dto: SubscriptionTermsDto, ip: string | null) {
    return this.billing.setTerms(schoolId, platformActor(adminId, schoolId, ip), dto);
  }

  async recordPayment(adminId: string, schoolId: string, dto: SubscriptionPaymentDto, ip: string | null) {
    const { payment, duplicate } = await this.billing.recordPayment(schoolId, platformActor(adminId, schoolId, ip), dto);
    return { duplicate, payment: { id: payment.id, amount: payment.amount, method: payment.method, reference: payment.reference, paidOn: payment.paidOn } };
  }

  setGrace(adminId: string, schoolId: string, dto: GraceDto, ip: string | null) {
    return this.billing.setGrace(schoolId, platformActor(adminId, schoolId, ip), dto.until);
  }

  async addNote(adminId: string, schoolId: string, dto: SupportNoteDto, ip: string | null) {
    await this.requireSchool(schoolId);
    const admin = await this.admins.findOneOrFail({ where: { id: adminId } });
    const note = await this.notes.save(this.notes.create({ schoolId, body: dto.body.trim(), authorName: admin.name }));
    await this.audit.record(platformActor(adminId, schoolId, ip), { action: 'create', table: 'support_notes', recordId: note.id });
    return { id: note.id, body: note.body, authorName: note.authorName, createdAt: note.createdAt };
  }

  // Gives the school's admin a new temporary password. The old one stops working at once.
  // The password is only shown here, once. It is stored as a hash, so it cannot be read back later.
  async resetAdminPassword(adminId: string, schoolId: string, ip: string | null) {
    const school = await this.schools.findOne({ where: { id: schoolId } });
    if (!school) throw new NotFoundException('School not found');
    const adminUserId = school.settings?.primaryAdminId;
    const user = adminUserId ? await this.users.findOne({ where: { id: adminUserId, schoolId: school.id } }) : null;
    if (!user) throw new NotFoundException('This school has no admin account to reset.');

    const password = temporaryPassword();
    user.passwordHash = await bcrypt.hash(password, 10);
    user.mustChangePassword = true;
    await this.users.save(user);
    await this.audit.record(
      { userId: adminId, schoolId: school.id, name: APPLICATION_ADMIN, roles: [], permissions: [], ip },
      { action: 'update', table: 'users', recordId: user.id, newValue: { temporaryPasswordIssued: true } },
    );

    return {
      admin: { name: user.fullName, email: user.email, phone: user.phone },
      handover: this.handover(school.name, user.fullName, user.email, password, school.settings?.signupCode ?? '', user.phone),
    };
  }

  private async requireSchool(schoolId: string): Promise<School> {
    const school = await this.schools.findOne({ where: { id: schoolId } });
    if (!school) throw new NotFoundException('School not found');
    return school;
  }

  private handover(schoolName: string, adminName: string, email: string, password: string, signupCode: string, phone: string | null) {
    return {
      subject: `Your Papillon Xule account for ${schoolName}`,
      message: handoverMessage({ schoolName, adminName, email, password, signupCode, appUrl: config.appUrl }),
      // The number to send the WhatsApp message to, or null when the school gave none.
      whatsappPhone: phone,
    };
  }

  private async freeSignupCode(): Promise<string> {
    for (let attempt = 0; attempt < 20; attempt++) {
      const code = signupCodeCandidate();
      const taken = await this.schools.createQueryBuilder('s').where("s.settings->>'signupCode' = :code", { code }).getOne();
      if (!taken) return code;
    }
    throw new ConflictException('Could not make a sign-up code. Try again.');
  }
}
