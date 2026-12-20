import { Column, Entity, Unique } from 'typeorm';
import { TenantBase } from '../../common/base.entity';

// One row per learner per day. `updatedAt` (from TenantBase) is what offline sync checks for conflicts.
@Entity('attendance_records')
@Unique(['schoolId', 'learnerId', 'onDate'])
export class AttendanceRecord extends TenantBase {
  @Column({ name: 'learner_id', type: 'uuid' })
  learnerId!: string;

  @Column({ name: 'class_id', type: 'uuid' })
  classId!: string;

  @Column({ name: 'on_date', type: 'date' })
  onDate!: string;

  @Column({ type: 'varchar', length: 10 })
  status!: 'present' | 'absent' | 'late' | 'excused';

  @Column({ name: 'marked_by_user_id', type: 'uuid', nullable: true })
  markedByUserId!: string | null;
}
