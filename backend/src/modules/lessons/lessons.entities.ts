import { Column, Entity } from 'typeorm';
import { TenantBase } from '../../common/base.entity';

// draft -> submitted -> approved, or submitted -> returned (with a reason).
// A returned plan goes back to its author as a draft, and the author resubmits.
// Only a draft can be changed or deleted, and only by its author.
export type PlanStatus = 'draft' | 'submitted' | 'approved' | 'returned';

// One lesson plan: a teacher's plan for one subject, one class, one week of a term.
// teacher_id is the author (a user). class_id, learning_area_id and term_id point at the school's existing rows.
@Entity('lesson_plans')
export class LessonPlan extends TenantBase {
  @Column({ name: 'teacher_id', type: 'uuid' })
  teacherId!: string;

  @Column({ name: 'class_id', type: 'uuid' })
  classId!: string;

  @Column({ name: 'learning_area_id', type: 'uuid' })
  learningAreaId!: string;

  @Column({ name: 'term_id', type: 'uuid' })
  termId!: string;

  // Week of the term, 1 to 14.
  @Column({ type: 'int' })
  week!: number;

  @Column({ type: 'date' })
  date!: string;

  @Column({ type: 'varchar', length: 200 })
  topic!: string;

  @Column({ type: 'text', nullable: true })
  objectives!: string | null;

  @Column({ type: 'text', nullable: true })
  activities!: string | null;

  @Column({ type: 'text', nullable: true })
  resources!: string | null;

  @Column({ type: 'varchar', length: 12, default: 'draft' })
  status!: PlanStatus;

  @Column({ name: 'submitted_at', type: 'timestamptz', nullable: true })
  submittedAt!: Date | null;

  // Who approved or returned the plan, and when. Kept after a resubmission for the record.
  @Column({ name: 'decided_by_user_id', type: 'uuid', nullable: true })
  decidedByUserId!: string | null;

  @Column({ name: 'decided_at', type: 'timestamptz', nullable: true })
  decidedAt!: Date | null;

  // The reason the approver gave when returning the plan. Cleared when the author resubmits.
  @Column({ name: 'return_reason', type: 'text', nullable: true })
  returnReason!: string | null;
}
