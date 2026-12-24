import { Column, Entity, Index, Unique } from 'typeorm';
import { TenantBase } from '../../common/base.entity';

// A boarding dormitory. Houses are not part of this build.
@Entity('dormitories')
@Unique(['schoolId', 'name'])
export class Dormitory extends TenantBase {
  @Column({ type: 'varchar', length: 60 })
  name!: string;

  // A boy is placed only in a boys' dormitory, and a girl only in a girls' one.
  @Column({ type: 'varchar', length: 6 })
  sex!: 'boys' | 'girls';

  @Column({ type: 'int' })
  capacity!: number;
}

// A learner's bed for one term. A place with no release date is active. One active place per learner per term.
@Entity('boarding_places')
@Index(['schoolId', 'learnerId', 'termId'])
export class BoardingPlace extends TenantBase {
  @Column({ name: 'learner_id', type: 'uuid' })
  learnerId!: string;

  @Column({ name: 'dormitory_id', type: 'uuid' })
  dormitoryId!: string;

  @Column({ name: 'term_id', type: 'uuid' })
  termId!: string;

  @Column({ name: 'allocated_on', type: 'date' })
  allocatedOn!: string;

  @Column({ name: 'released_on', type: 'date', nullable: true })
  releasedOn!: string | null;

  @Column({ name: 'recorded_by_user_id', type: 'uuid', nullable: true })
  recordedByUserId!: string | null;

  @Column({ name: 'recorded_by_name', type: 'varchar', length: 80 })
  recordedByName!: string;
}

export const ROLL_STATUSES = ['present', 'absent', 'exeat'] as const;
export type RollStatus = (typeof ROLL_STATUSES)[number];

// One row per boarder per evening. Taking the roll again for the same date updates the row.
@Entity('boarding_roll_entries')
@Unique(['schoolId', 'rollDate', 'learnerId'])
export class BoardingRollEntry extends TenantBase {
  @Column({ name: 'roll_date', type: 'date' })
  rollDate!: string;

  @Column({ name: 'learner_id', type: 'uuid' })
  learnerId!: string;

  // present, absent, exeat (away on an approved exeat or leave-out)
  @Column({ type: 'varchar', length: 8 })
  status!: RollStatus;

  @Column({ type: 'varchar', length: 200, nullable: true })
  note!: string | null;

  @Column({ name: 'recorded_by_user_id', type: 'uuid', nullable: true })
  recordedByUserId!: string | null;

  @Column({ name: 'recorded_by_name', type: 'varchar', length: 80 })
  recordedByName!: string;
}

export const EXEAT_STATUSES = ['pending', 'approved', 'declined'] as const;
export type ExeatStatus = (typeof EXEAT_STATUSES)[number];

// An exeat (short leave) or a leave-out (longer leave). A learner on an approved one is away on those dates.
@Entity('exeats')
export class Exeat extends TenantBase {
  @Column({ name: 'learner_id', type: 'uuid' })
  learnerId!: string;

  @Column({ type: 'varchar', length: 10 })
  kind!: 'exeat' | 'leave_out';

  @Column({ name: 'from_on', type: 'date' })
  fromOn!: string;

  @Column({ name: 'to_on', type: 'date' })
  toOn!: string;

  @Column({ type: 'varchar', length: 300 })
  reason!: string;

  // pending until the warden or head teacher decides.
  @Column({ type: 'varchar', length: 10, default: 'pending' })
  status!: ExeatStatus;

  @Column({ name: 'decided_by_user_id', type: 'uuid', nullable: true })
  decidedByUserId!: string | null;

  @Column({ name: 'decided_by_name', type: 'varchar', length: 80, nullable: true })
  decidedByName!: string | null;

  @Column({ name: 'decided_at', type: 'timestamptz', nullable: true })
  decidedAt!: Date | null;

  @Column({ name: 'recorded_by_user_id', type: 'uuid', nullable: true })
  recordedByUserId!: string | null;

  @Column({ name: 'recorded_by_name', type: 'varchar', length: 80 })
  recordedByName!: string;
}
