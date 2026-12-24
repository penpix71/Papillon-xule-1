import { Column, Entity, Unique } from 'typeorm';
import { TenantBase } from '../../common/base.entity';

export const EMPLOYMENT_TYPES = ['permanent', 'contract', 'part_time', 'temporary'] as const;
export const LEAVE_TYPES = ['annual', 'study', 'maternity', 'paternity', 'other'] as const;
export const LEAVE_STATUSES = ['pending', 'approved', 'declined'] as const;

// A member of staff. userId is optional: it links the record to a login account of the same school.
// NSSF number and TIN are optional text, because not every member of staff has them yet.
@Entity('staff_members')
@Unique(['schoolId', 'staffNo'])
@Unique(['schoolId', 'userId'])
export class StaffMember extends TenantBase {
  @Column({ name: 'user_id', type: 'uuid', nullable: true })
  userId!: string | null;

  @Column({ name: 'staff_no', type: 'varchar', length: 24 })
  staffNo!: string;

  @Column({ name: 'full_name', type: 'varchar', length: 120 })
  fullName!: string;

  @Column({ type: 'varchar', length: 80 })
  department!: string;

  @Column({ type: 'varchar', length: 80 })
  post!: string;

  @Column({ name: 'employment_type', type: 'varchar', length: 16 })
  employmentType!: string;

  @Column({ name: 'start_date', type: 'date' })
  startDate!: string;

  // Blank while the person is still employed. A date means the employment has ended.
  @Column({ name: 'end_date', type: 'date', nullable: true })
  endDate!: string | null;

  @Column({ name: 'nssf_no', type: 'varchar', length: 20, nullable: true })
  nssfNo!: string | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  tin!: string | null;
}

// A leave request. It deliberately has no reason field: medical reasons must not be stored here.
// Days are inclusive calendar days from start to end (see leaveDays in hr.service.ts).
@Entity('leave_requests')
export class LeaveRequest extends TenantBase {
  @Column({ name: 'staff_id', type: 'uuid' })
  staffId!: string;

  @Column({ type: 'varchar', length: 12 })
  type!: string;

  @Column({ name: 'start_date', type: 'date' })
  startDate!: string;

  @Column({ name: 'end_date', type: 'date' })
  endDate!: string;

  @Column({ type: 'int' })
  days!: number;

  // pending, then approved or declined. Once decided, it does not change.
  @Column({ type: 'varchar', length: 10, default: 'pending' })
  status!: string;

  @Column({ name: 'requested_by_user_id', type: 'uuid', nullable: true })
  requestedByUserId!: string | null;

  @Column({ name: 'decided_by_user_id', type: 'uuid', nullable: true })
  decidedByUserId!: string | null;

  @Column({ name: 'decided_at', type: 'timestamptz', nullable: true })
  decidedAt!: Date | null;
}
