import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, Unique } from 'typeorm';
import { TenantBase } from '../../common/base.entity';
import { GradeBand } from '../../common/util';

export interface SchoolSettings {
  address?: string;
  phone?: string;
  headTeacherName?: string;
  receiptPrefix?: string;
  gradeBands?: GradeBand[];
  // Code the school gives to people it invites to sign up. Without it, nobody can ask for an account.
  signupCode?: string;
  // The head teacher account the application admin created for this school. Its credentials can be reset.
  primaryAdminId?: string;
  // Motto printed under the school name on term reports. Default: "Knowledge is light".
  motto?: string;
  // Grade key for term reports (MOT and EOT). Default: the key in modules/termreports. Does not change gradeBands.
  reportGrades?: { min: number; grade: string; descriptor: string }[];
}

@Entity('schools')
export class School {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  name!: string;

  @Column({ name: 'emis_number', type: 'varchar', nullable: true })
  emisNumber!: string | null;

  @Column({ name: 'school_type', type: 'varchar', default: 'secondary' })
  schoolType!: string;

  @Column({ name: 'boarding_mode', type: 'varchar', default: 'day_and_boarding' })
  boardingMode!: string;

  @Column({ type: 'jsonb', default: () => "'{}'" })
  settings!: SchoolSettings;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}

@Entity('academic_years')
@Unique(['schoolId', 'name'])
export class AcademicYear extends TenantBase {
  @Column({ type: 'varchar' })
  name!: string;

  @Column({ name: 'starts_on', type: 'date' })
  startsOn!: string;

  @Column({ name: 'ends_on', type: 'date' })
  endsOn!: string;

  // A closed year cannot take new terms. Closing it also closes its terms; opening it does not reopen them.
  @Column({ name: 'is_closed', type: 'boolean', default: false })
  isClosed!: boolean;
}

@Entity('terms')
@Unique(['schoolId', 'yearId', 'ordinal'])
export class Term extends TenantBase {
  @Column({ name: 'year_id', type: 'uuid' })
  yearId!: string;

  @Column({ type: 'varchar' })
  name!: string;

  @Column({ type: 'int' })
  ordinal!: number;

  @Column({ name: 'starts_on', type: 'date' })
  startsOn!: string;

  @Column({ name: 'ends_on', type: 'date' })
  endsOn!: string;

  @Column({ name: 'is_current', type: 'boolean', default: false })
  isCurrent!: boolean;

  // A closed term locks attendance and marks. Invoices and payments still work, so arrears can be cleared.
  @Column({ name: 'is_closed', type: 'boolean', default: false })
  isClosed!: boolean;
}

@Entity('school_classes')
@Unique(['schoolId', 'name'])
export class SchoolClass extends TenantBase {
  @Column({ type: 'varchar', length: 12 })
  level!: string;

  @Column({ type: 'varchar', length: 4, nullable: true })
  stream!: string | null;

  @Column({ type: 'varchar', length: 20 })
  name!: string;

  @Column({ name: 'class_teacher_id', type: 'uuid', nullable: true })
  classTeacherId!: string | null;
}

@Entity('learning_areas')
@Unique(['schoolId', 'code'])
export class LearningArea extends TenantBase {
  @Column({ type: 'varchar', length: 16 })
  code!: string;

  @Column({ type: 'varchar' })
  name!: string;

  @Column({ type: 'varchar', default: '' })
  department!: string;

  @Column({ type: 'varchar', default: 'UCE' })
  curriculum!: string;

  @Column({ type: 'simple-array', nullable: true })
  levels!: string[] | null;
}

// Backs nextCounter(). One row per school per key.
@Entity('school_counters')
@Unique(['schoolId', 'key'])
export class SchoolCounter extends TenantBase {
  @Column({ type: 'varchar' })
  key!: string;

  @Column({ type: 'int', default: 0 })
  value!: number;
}
