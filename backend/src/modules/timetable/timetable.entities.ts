import { Column, Entity, Unique } from 'typeorm';
import { TenantBase } from '../../common/base.entity';

// One lesson period on one weekday of a term, for example "Period 1, Monday, 08:00 to 08:40".
// Weekday: 1 = Monday ... 6 = Saturday. Times are 24-hour HH:MM strings.
@Entity('timetable_periods')
@Unique(['schoolId', 'termId', 'weekday', 'name'])
export class TermPeriod extends TenantBase {
  @Column({ name: 'term_id', type: 'uuid' })
  termId!: string;

  @Column({ type: 'int' })
  weekday!: number;

  @Column({ type: 'varchar', length: 30 })
  name!: string;

  @Column({ name: 'start_time', type: 'varchar', length: 5 })
  startTime!: string;

  @Column({ name: 'end_time', type: 'varchar', length: 5 })
  endTime!: string;
}

// A class has one subject, with one teacher and one room, in one period. The clash rules are in timetable.clash.ts.
// class_id, learning_area_id and teacher_id point at the school's existing class, subject and user rows.
@Entity('timetable_slots')
export class TimetableSlot extends TenantBase {
  @Column({ name: 'term_id', type: 'uuid' })
  termId!: string;

  @Column({ name: 'class_id', type: 'uuid' })
  classId!: string;

  @Column({ name: 'learning_area_id', type: 'uuid' })
  learningAreaId!: string;

  // Null for a slot with no teacher (for example, a free games slot). Such a slot never clashes on the teacher.
  @Column({ name: 'teacher_id', type: 'uuid', nullable: true })
  teacherId!: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  room!: string | null;

  @Column({ type: 'int' })
  weekday!: number;

  @Column({ name: 'period_id', type: 'uuid' })
  periodId!: string;
}
