import { Column, CreateDateColumn, Entity, Unique } from 'typeorm';
import { TenantBase } from '../../common/base.entity';

@Entity('users')
export class User extends TenantBase {
  // Email is unique across the platform, so one login always maps to one school.
  @Column({ type: 'varchar', unique: true })
  email!: string;

  @Column({ name: 'full_name', type: 'varchar' })
  fullName!: string;

  @Column({ type: 'varchar', nullable: true })
  phone!: string | null;

  @Column({ name: 'password_hash', type: 'varchar' })
  passwordHash!: string;

  // 'pending' (asked to sign up, waiting for approval), 'active', or 'disabled'.
  @Column({ type: 'varchar', default: 'active' })
  status!: string;

  // Set when the person asked for the account themselves. Blank for accounts the school created.
  @Column({ name: 'requested_role', type: 'varchar', nullable: true })
  requestedRole!: string | null;

  @Column({ name: 'signup_note', type: 'text', nullable: true })
  signupNote!: string | null;

  // Set for the first account of a school, which gets a temporary password. Cleared when the person chooses their own.
  @Column({ name: 'must_change_password', type: 'boolean', default: false })
  mustChangePassword!: boolean;

  @Column({ name: 'last_login_at', type: 'timestamptz', nullable: true })
  lastLoginAt!: Date | null;
}

// A user can hold several roles at once. Roles are defined in code (see common/permissions.ts).
@Entity('role_assignments')
@Unique(['schoolId', 'userId', 'roleCode'])
export class RoleAssignment extends TenantBase {
  @Column({ name: 'user_id', type: 'uuid' })
  userId!: string;

  @Column({ name: 'role_code', type: 'varchar' })
  roleCode!: string;
}

@Entity('password_reset_tokens')
export class PasswordResetToken {
  @Column({ type: 'uuid', primary: true, default: () => 'gen_random_uuid()' })
  id!: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId!: string;

  @Column({ name: 'token_hash', type: 'varchar' })
  tokenHash!: string;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt!: Date;

  @Column({ name: 'used_at', type: 'timestamptz', nullable: true })
  usedAt!: Date | null;

  // Wrong codes tried so far. The code stops working after five.
  @Column({ type: 'int', default: 0 })
  attempts!: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
