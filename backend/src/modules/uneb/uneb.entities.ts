import { Column, Entity, Unique } from 'typeorm';
import { TenantBase } from '../../common/base.entity';

// The three UNEB examinations a school enters candidates for. Each sits in one class level.
// Subjects come from the school's learning areas, whose curriculum field matches the exam (PLE, UCE or UACE).
export const UNEB_EXAMS = {
  PLE: { label: 'Primary Leaving Examination (PLE)', classLevel: 'P7', curriculum: 'PLE' },
  UCE: { label: 'Uganda Certificate of Education (UCE)', classLevel: 'S4', curriculum: 'UCE' },
  UACE: { label: 'Uganda Advanced Certificate of Education (UACE)', classLevel: 'S6', curriculum: 'UACE' },
} as const;

export type ExamLevel = keyof typeof UNEB_EXAMS;
export const EXAM_LEVELS = Object.keys(UNEB_EXAMS) as ExamLevel[];

// One batch per school, academic year and exam. It is a draft until submitted to UNEB, then it is locked.
@Entity('uneb_batches')
@Unique(['schoolId', 'yearId', 'examLevel'])
export class UnebBatch extends TenantBase {
  // The exam year: the existing academic year the candidates sit in.
  @Column({ name: 'year_id', type: 'uuid' })
  yearId!: string;

  @Column({ name: 'exam_level', type: 'varchar', length: 4 })
  examLevel!: ExamLevel;

  // draft, submitted
  @Column({ type: 'varchar', length: 12, default: 'draft' })
  status!: 'draft' | 'submitted';

  // The reference the registrar gives UNEB at submission, if any.
  @Column({ name: 'submission_ref', type: 'varchar', length: 60, nullable: true })
  submissionRef!: string | null;

  @Column({ name: 'submitted_at', type: 'timestamptz', nullable: true })
  submittedAt!: Date | null;

  @Column({ name: 'submitted_by_user_id', type: 'uuid', nullable: true })
  submittedByUserId!: string | null;

  @Column({ name: 'submitted_by_name', type: 'varchar', length: 80, nullable: true })
  submittedByName!: string | null;
}

// A learner entered for the exam. UNEB issues the index number, so it can stay blank until UNEB gives it.
@Entity('uneb_candidates')
@Unique(['schoolId', 'batchId', 'learnerId'])
@Unique(['schoolId', 'batchId', 'indexNumber'])
export class UnebCandidate extends TenantBase {
  @Column({ name: 'batch_id', type: 'uuid' })
  batchId!: string;

  @Column({ name: 'learner_id', type: 'uuid' })
  learnerId!: string;

  @Column({ name: 'index_number', type: 'varchar', length: 24, nullable: true })
  indexNumber!: string | null;
}

// One subject a candidate sits. The subject is the school's learning area.
@Entity('uneb_entries')
@Unique(['schoolId', 'candidateId', 'learningAreaId'])
export class UnebEntry extends TenantBase {
  @Column({ name: 'candidate_id', type: 'uuid' })
  candidateId!: string;

  @Column({ name: 'learning_area_id', type: 'uuid' })
  learningAreaId!: string;
}
