import { Column, Entity, Unique } from 'typeorm';
import { TenantBase, decimalTransformer } from '../../common/base.entity';

// open -> moderated (HOD) -> locked (DOS). Only the DOS can reopen, and the reason is kept.
@Entity('assessments')
export class Assessment extends TenantBase {
  @Column({ name: 'class_id', type: 'uuid' })
  classId!: string;

  @Column({ name: 'learning_area_id', type: 'uuid' })
  learningAreaId!: string;

  @Column({ name: 'term_id', type: 'uuid' })
  termId!: string;

  @Column({ type: 'varchar', length: 80 })
  title!: string;

  @Column({ type: 'varchar', length: 12, default: 'test' })
  kind!: string;

  @Column({ name: 'max_score', type: 'int', default: 100 })
  maxScore!: number;

  // Percent of the subject this assessment counts for. Weights in one subject are normalised.
  @Column({ type: 'int', default: 100 })
  weight!: number;

  @Column({ type: 'varchar', length: 12, default: 'open' })
  status!: 'open' | 'moderated' | 'locked';

  @Column({ name: 'created_by_user_id', type: 'uuid', nullable: true })
  createdByUserId!: string | null;

  @Column({ name: 'moderated_by_user_id', type: 'uuid', nullable: true })
  moderatedByUserId!: string | null;

  @Column({ name: 'moderated_at', type: 'timestamptz', nullable: true })
  moderatedAt!: Date | null;

  @Column({ name: 'locked_by_user_id', type: 'uuid', nullable: true })
  lockedByUserId!: string | null;

  @Column({ name: 'locked_at', type: 'timestamptz', nullable: true })
  lockedAt!: Date | null;

  @Column({ name: 'reopen_reason', type: 'text', nullable: true })
  reopenReason!: string | null;

  @Column({ name: 'reopened_by_user_id', type: 'uuid', nullable: true })
  reopenedByUserId!: string | null;

  @Column({ name: 'reopened_at', type: 'timestamptz', nullable: true })
  reopenedAt!: Date | null;
}

@Entity('marks')
@Unique(['schoolId', 'assessmentId', 'learnerId'])
export class Mark extends TenantBase {
  @Column({ name: 'assessment_id', type: 'uuid' })
  assessmentId!: string;

  @Column({ name: 'learner_id', type: 'uuid' })
  learnerId!: string;

  @Column({ type: 'numeric', precision: 6, scale: 1, nullable: true, transformer: decimalTransformer })
  score!: number | null;

  @Column({ type: 'boolean', default: false })
  absent!: boolean;

  @Column({ name: 'entered_by_user_id', type: 'uuid', nullable: true })
  enteredByUserId!: string | null;
}
