import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcryptjs';
import { createHmac, randomInt, timingSafeEqual } from 'crypto';
import { IsNull, MoreThan, Repository } from 'typeorm';
import { AuditService } from '../../common/audit/audit.service';
import { Actor } from '../../common/decorators';
import { config } from '../../config';
import { AccessService } from '../../common/access/access.service';
import { PasswordResetToken, RoleAssignment, User } from '../users/user.entities';
import { UsersService } from '../users/users.service';
import { SignupDto } from '../users/dto';
import { FailureLimiter, LOGIN_WINDOW_MS, tooManyAttempts } from '../../common/rate-limit';
import { School } from '../school/school.entities';
import { normalizeUgandaPhone } from '../../common/util';
import { emailProviderFromConfig } from '../../common/email';
import { smsProviderFromConfig } from '../messaging/sms.provider';

const RESET_COOLDOWN_MS = 60 * 1000;
const RESET_LIFETIME_MS = 15 * 60 * 1000;
const MAX_RESET_ATTEMPTS = 5;

// The code is stored as a keyed hash, so it cannot be read back from the database.
const codeHash = (userId: string, code: string) =>
  createHmac('sha256', config.jwtSecret).update(`${userId}:${code}`).digest('hex');

@Injectable()
export class AuthService {
  private readonly log = new Logger('Auth');
  // Failed sign-ins are counted per email and per IP. Too many in 15 minutes blocks further tries until the window passes.
  private readonly loginByEmail = new FailureLimiter(10, LOGIN_WINDOW_MS);
  private readonly loginByIp = new FailureLimiter(100, LOGIN_WINDOW_MS);

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(RoleAssignment) private readonly roles: Repository<RoleAssignment>,
    @InjectRepository(PasswordResetToken) private readonly resets: Repository<PasswordResetToken>,
    @InjectRepository(School) private readonly schools: Repository<School>,
    private readonly jwt: JwtService,
    private readonly audit: AuditService,
    private readonly usersService: UsersService,
    private readonly access: AccessService,
  ) {}

  async login(email: string, password: string, ip: string | null) {
    const emailKey = email.toLowerCase();
    const ipKey = ip ?? 'unknown';
    if (this.loginByEmail.isBlocked(emailKey) || this.loginByIp.isBlocked(ipKey)) throw tooManyAttempts();
    const user = await this.users.findOne({ where: { email: emailKey } });
    const ok = user ? await bcrypt.compare(password, user.passwordHash) : false;
    if (!user || !ok) {
      this.loginByEmail.recordFailure(emailKey);
      this.loginByIp.recordFailure(ipKey);
      throw new UnauthorizedException('Email or password is not right');
    }
    this.loginByEmail.clear(emailKey);
    // Only a person who has the right password is told why the account cannot be used yet.
    if (user.status === 'pending') {
      throw new ForbiddenException('Your request is waiting for the school to approve it. You can sign in once it is approved.');
    }
    if (user.status !== 'active') {
      throw new ForbiddenException('This account is switched off. Ask the school office to turn it back on.');
    }
    const roles = (await this.usersService.rolesFor(user.schoolId, [user.id])).get(user.id) ?? [];
    user.lastLoginAt = new Date();
    await this.users.save(user);
    const token = await this.schoolToken(user, roles);
    await this.audit.record(
      { userId: user.id, schoolId: user.schoolId, name: user.fullName, roles, permissions: [], ip },
      { action: 'login', table: 'users', recordId: user.id },
    );
    return { token, mustChangePassword: user.mustChangePassword, user: { ...this.usersService.publicView(user), roles } };
  }

  // A school token. While the password is temporary, the token says so and only the password routes accept it.
  private schoolToken(user: User, roles: string[]) {
    return this.jwt.signAsync({
      sub: user.id,
      schoolId: user.schoolId,
      roles,
      name: user.fullName,
      ...(user.mustChangePassword ? { mc: true } : {}),
    });
  }

  // Public sign-up. The person needs the school's sign-up code. The account waits as 'pending' with no roles
  // until an admin approves it and chooses its roles.
  async signup(dto: SignupDto, ip: string | null) {
    const code = dto.schoolCode.trim().toUpperCase();
    const school = await this.schools
      .createQueryBuilder('s')
      .where("s.settings->>'signupCode' = :code", { code })
      .getOne();
    if (!school) throw new BadRequestException('That sign-up code is not right. Ask the school office for the code.');

    const email = dto.email.toLowerCase();
    if (await this.users.findOne({ where: { email } })) {
      throw new ConflictException('That email already has an account. Try signing in, or ask the school office for help.');
    }
    const passwordHash = await bcrypt.hash(dto.password, 10);
    const user = await this.users.save(
      this.users.create({
        schoolId: school.id,
        email,
        fullName: dto.fullName.trim(),
        phone: dto.phone?.trim() || null,
        passwordHash,
        status: 'pending',
        requestedRole: dto.requestedRole,
        signupNote: dto.note?.trim() || null,
      }),
    );
    await this.audit.record(
      { userId: user.id, schoolId: school.id, name: user.fullName, roles: [], permissions: [], ip },
      { action: 'create', table: 'users', recordId: user.id, newValue: { email, requestedRole: dto.requestedRole, status: 'pending' } },
    );
    return { ok: true, message: 'Thank you. Your request has gone to the school. You can sign in once it is approved.' };
  }

  async me(actor: Actor) {
    const user = await this.users.findOneOrFail({ where: { id: actor.userId } });
    return {
      user: { ...this.usersService.publicView(user), roles: actor.roles },
      permissions: await this.access.forRoles(actor.schoolId, actor.roles),
      mustChangePassword: user.mustChangePassword,
    };
  }

  // Returns a fresh token. The old one still carries the temporary-password flag, so the app replaces it.
  async changePassword(actor: Actor, currentPassword: string, newPassword: string) {
    const user = await this.users.findOneOrFail({ where: { id: actor.userId } });
    if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
      throw new BadRequestException('Current password is not right');
    }
    user.passwordHash = await bcrypt.hash(newPassword, 10);
    user.mustChangePassword = false;
    await this.users.save(user);
    await this.audit.record(actor, { action: 'update', table: 'users', recordId: user.id, oldValue: null, newValue: { passwordChanged: true } });
    const token = await this.schoolToken(user, actor.roles);
    return { ok: true, token };
  }

  // A six-digit code goes by email, and by SMS when the account has a phone number. It lasts 15 minutes,
  // works for five tries, and a new one can be asked for once a minute.
  // The reply is the same whether or not the email has an account, so it cannot be used to find which emails exist.
  async requestReset(email: string) {
    const reply = {
      message: 'If that email has an account, a reset code has been sent to it by email, and by SMS if a phone number is on the account.',
    };
    const user = await this.users.findOne({ where: { email: email.toLowerCase() } });
    if (!user) return reply;

    const latest = await this.resets.findOne({ where: { userId: user.id }, order: { createdAt: 'DESC' } });
    if (latest && Date.now() - latest.createdAt.getTime() < RESET_COOLDOWN_MS) return reply;

    // Older codes stop working as soon as a new one is sent.
    await this.resets.update({ userId: user.id, usedAt: IsNull() }, { usedAt: new Date() });
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await this.resets.save(
      this.resets.create({
        userId: user.id,
        tokenHash: codeHash(user.id, code),
        expiresAt: new Date(Date.now() + RESET_LIFETIME_MS),
        usedAt: null,
        attempts: 0,
      }),
    );
    await this.deliverCode(user, code);
    return { ...reply, ...(config.exposeResetToken ? { devCode: code } : {}) };
  }

  private async deliverCode(user: User, code: string) {
    const text = `Papillon Xule: your password reset code is ${code}. It expires in 15 minutes. If you did not ask for it, ignore this message.`;
    await emailProviderFromConfig()
      .send(user.email, 'Your Papillon Xule reset code', text)
      .catch((e) => this.log.error(`Reset code email failed for ${user.email}: ${e.message}`));
    let phone: string | null = null;
    try {
      phone = normalizeUgandaPhone(user.phone);
    } catch {
      phone = null;
    }
    if (phone) {
      await smsProviderFromConfig()
        .send(phone, text, config.sms.senderId)
        .catch((e) => this.log.error(`Reset code SMS failed for ${user.email}: ${e.message}`));
    }
  }

  async confirmReset(email: string, code: string, newPassword: string) {
    // The same message for every failure, so the reply does not show which part was wrong.
    const fail = () => new BadRequestException('That code is not right or has expired. Ask for a new code.');
    const user = await this.users.findOne({ where: { email: email.toLowerCase() } });
    if (!user) throw fail();
    const row = await this.resets.findOne({
      where: { userId: user.id, usedAt: IsNull(), expiresAt: MoreThan(new Date()) },
      order: { createdAt: 'DESC' },
    });
    if (!row || row.attempts >= MAX_RESET_ATTEMPTS) throw fail();
    const given = Buffer.from(codeHash(user.id, code));
    const expected = Buffer.from(row.tokenHash);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      row.attempts += 1;
      await this.resets.save(row);
      throw fail();
    }
    user.passwordHash = await bcrypt.hash(newPassword, 10);
    user.mustChangePassword = false;
    await this.users.save(user);
    await this.resets.update({ userId: user.id, usedAt: IsNull() }, { usedAt: new Date() });
    await this.audit.record(
      { userId: user.id, schoolId: user.schoolId, name: user.fullName, roles: [], permissions: [], ip: null },
      { action: 'update', table: 'users', recordId: user.id, newValue: { passwordReset: true } },
    );
    return { ok: true };
  }
}
