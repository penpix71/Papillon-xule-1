import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcryptjs';
import { In, Repository } from 'typeorm';
import { AuditService } from '../../common/audit/audit.service';
import { Actor } from '../../common/decorators';
import { RoleCodes } from '../../common/permissions';
import { RoleAssignment, User } from './user.entities';
import { AssignRolesDto, CreateUserDto } from './dto';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(RoleAssignment) private readonly roles: Repository<RoleAssignment>,
    private readonly audit: AuditService,
  ) {}

  async rolesFor(schoolId: string, userIds: string[]): Promise<Map<string, string[]>> {
    const map = new Map<string, string[]>();
    if (userIds.length === 0) return map;
    const rows = await this.roles.find({ where: { schoolId, userId: In(userIds) } });
    for (const r of rows) {
      map.set(r.userId, [...(map.get(r.userId) ?? []), r.roleCode]);
    }
    return map;
  }

  async list(schoolId: string) {
    const users = await this.users.find({ where: { schoolId }, order: { fullName: 'ASC' } });
    const roleMap = await this.rolesFor(schoolId, users.map((u) => u.id));
    return users.map((u) => ({ ...this.publicView(u), roles: roleMap.get(u.id) ?? [] }));
  }

  async getOne(schoolId: string, id: string) {
    const user = await this.users.findOne({ where: { id, schoolId } });
    if (!user) throw new NotFoundException('User not found');
    const roleMap = await this.rolesFor(schoolId, [id]);
    return { ...this.publicView(user), roles: roleMap.get(id) ?? [] };
  }

  async create(actor: Actor, dto: CreateUserDto) {
    this.assertRoles(dto.roles);
    const email = dto.email.toLowerCase();
    const exists = await this.users.findOne({ where: { email } });
    if (exists) throw new ConflictException('That email already has an account');
    const passwordHash = await bcrypt.hash(dto.password, 10);
    const saved = await this.users.manager.transaction(async (m) => {
      const user = await m.getRepository(User).save(
        // The password the admin sets is a starting one. The person must choose their own at first sign-in.
        m.getRepository(User).create({ schoolId: actor.schoolId, email, fullName: dto.fullName, phone: dto.phone ?? null, passwordHash, status: 'active', mustChangePassword: true }),
      );
      await m.getRepository(RoleAssignment).save(
        dto.roles.map((roleCode) => m.getRepository(RoleAssignment).create({ schoolId: actor.schoolId, userId: user.id, roleCode })),
      );
      await this.audit.record(actor, { action: 'create', table: 'users', recordId: user.id, newValue: { email, fullName: dto.fullName, roles: dto.roles } }, m);
      return user;
    });
    return { ...this.publicView(saved), roles: dto.roles };
  }

  async assignRoles(actor: Actor, userId: string, dto: AssignRolesDto) {
    this.assertRoles(dto.roles);
    const user = await this.users.findOne({ where: { id: userId, schoolId: actor.schoolId } });
    if (!user) throw new NotFoundException('User not found');
    const before = (await this.rolesFor(actor.schoolId, [userId])).get(userId) ?? [];
    await this.roles.manager.transaction(async (m) => {
      await m.getRepository(RoleAssignment).delete({ schoolId: actor.schoolId, userId });
      await m.getRepository(RoleAssignment).save(
        dto.roles.map((roleCode) => m.getRepository(RoleAssignment).create({ schoolId: actor.schoolId, userId, roleCode })),
      );
      await this.audit.record(actor, { action: 'update', table: 'role_assignments', recordId: userId, oldValue: { roles: before }, newValue: { roles: dto.roles } }, m);
    });
    return this.getOne(actor.schoolId, userId);
  }

  async setStatus(actor: Actor, userId: string, status: string) {
    const user = await this.users.findOne({ where: { id: userId, schoolId: actor.schoolId } });
    if (!user) throw new NotFoundException('User not found');
    if (user.id === actor.userId) throw new BadRequestException('You cannot disable your own account');
    const before = user.status;
    user.status = status;
    await this.users.save(user);
    await this.audit.record(actor, { action: 'update', table: 'users', recordId: userId, oldValue: { status: before }, newValue: { status } });
    return this.getOne(actor.schoolId, userId);
  }

  publicView(u: User) {
    return {
      id: u.id,
      schoolId: u.schoolId,
      email: u.email,
      fullName: u.fullName,
      phone: u.phone,
      status: u.status,
      lastLoginAt: u.lastLoginAt,
      requestedRole: u.requestedRole,
      signupNote: u.signupNote,
    };
  }

  private assertRoles(roles: string[]) {
    const bad = roles.filter((r) => !(RoleCodes as readonly string[]).includes(r));
    if (bad.length) throw new BadRequestException(`Unknown roles: ${bad.join(', ')}`);
  }
}
