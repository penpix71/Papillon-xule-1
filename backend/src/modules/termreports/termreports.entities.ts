import { Column, Entity, Unique } from 'typeorm';
import { decimalTransformer, TenantBase } from '../../common/base.entity';

// Who teaches one paper of a subject to a class. A paper can have several teachers. A teacher may enter the AOIs and
// marks of the papers they are assigned to, and nothing of the other paper. The DOS can enter a paper only with an
// approved delegation that names the teacher and the paper.
@Entity('subject_assignments')
@Unique(['schoolId', 'classId', 'learningAreaId', 'paper', 'teacherUserId'])
export class SubjectAssignment extends TenantBase {
  @Column({ name: 'class_id', type: 'uuid' })
  classId!: string;

  @Column({ name: 'learning_area_id', type: 'uuid' })
  learningAreaId!: string;

  // 1 or 2.
  @Column({ type: 'smallint' })
  paper!: number;

  @Column({ name: 'teacher_user_id', type: 'uuid' })
  teacherUserId!: string;

  @Column({ name: 'assigned_by_user_id', type: 'uuid', nullable: true })
  assignedByUserId!: string | null;
}

// One row per learner, subject and term. Each paper has its own AOI 1-3 and its own marks. The stamp columns hold the
// latest write; the audit log keeps every write.
@Entity('report_marks')
@Unique(['schoolId', 'learnerId', 'learningAreaId', 'termId'])
export class ReportMark extends TenantBase {
  @Column({ name: 'learner_id', type: 'uuid' })
  learnerId!: string;

  @Column({ name: 'class_id', type: 'uuid' })
  classId!: string;

  @Column({ name: 'learning_area_id', type: 'uuid' })
  learningAreaId!: string;

  @Column({ name: 'term_id', type: 'uuid' })
  termId!: string;

  // AOI 1-3 for paper 1 and for paper 2. The report merges them into one value per subject (see mergedAoi in calc).
  @Column({ name: 'aoi1_p1', type: 'numeric', precision: 4, scale: 1, nullable: true, transformer: decimalTransformer })
  aoi1_p1!: number | null;

  @Column({ name: 'aoi2_p1', type: 'numeric', precision: 4, scale: 1, nullable: true, transformer: decimalTransformer })
  aoi2_p1!: number | null;

  @Column({ name: 'aoi3_p1', type: 'numeric', precision: 4, scale: 1, nullable: true, transformer: decimalTransformer })
  aoi3_p1!: number | null;

  @Column({ name: 'aoi1_p2', type: 'numeric', precision: 4, scale: 1, nullable: true, transformer: decimalTransformer })
  aoi1_p2!: number | null;

  @Column({ name: 'aoi2_p2', type: 'numeric', precision: 4, scale: 1, nullable: true, transformer: decimalTransformer })
  aoi2_p2!: number | null;

  @Column({ name: 'aoi3_p2', type: 'numeric', precision: 4, scale: 1, nullable: true, transformer: decimalTransformer })
  aoi3_p2!: number | null;

  @Column({ type: 'numeric', precision: 5, scale: 1, nullable: true, transformer: decimalTransformer })
  mot1!: number | null;

  @Column({ type: 'numeric', precision: 5, scale: 1, nullable: true, transformer: decimalTransformer })
  mot2!: number | null;

  @Column({ type: 'numeric', precision: 5, scale: 1, nullable: true, transformer: decimalTransformer })
  eot1!: number | null;

  @Column({ type: 'numeric', precision: 5, scale: 1, nullable: true, transformer: decimalTransformer })
  eot2!: number | null;

  // The person who typed the latest value.
  @Column({ name: 'entered_by_user_id', type: 'uuid', nullable: true })
  enteredByUserId!: string | null;

  // The subject teacher, when a DOS entered the value in their place.
  @Column({ name: 'on_behalf_of_user_id', type: 'uuid', nullable: true })
  onBehalfOfUserId!: string | null;

  // The head teacher who approved the delegation the DOS used.
  @Column({ name: 'approved_by_user_id', type: 'uuid', nullable: true })
  approvedByUserId!: string | null;

  @Column({ name: 'approved_at', type: 'timestamptz', nullable: true })
  approvedAt!: Date | null;

  @Column({ name: 'entered_at', type: 'timestamptz', nullable: true })
  enteredAt!: Date | null;
}

// A DOS asks to enter one paper's marks for one of its teachers (kind entry), or to change that paper's MOT marks
// after EOT opens (kind unlock_mot). It names the class, subject, paper and teacher. Approval lasts seven days from the
// head teacher's decision.
@Entity('mark_delegations')
export class MarkDelegation extends TenantBase {
  // entry | unlock_mot
  @Column({ type: 'varchar', length: 16 })
  kind!: string;

  // pending | approved | rejected | revoked
  @Column({ type: 'varchar', length: 12, default: 'pending' })
  status!: string;

  @Column({ name: 'class_id', type: 'uuid' })
  classId!: string;

  @Column({ name: 'learning_area_id', type: 'uuid' })
  learningAreaId!: string;

  @Column({ name: 'term_id', type: 'uuid' })
  termId!: string;

  // 1 or 2.
  @Column({ type: 'smallint' })
  paper!: number;

  @Column({ name: 'teacher_user_id', type: 'uuid' })
  teacherUserId!: string;

  @Column({ name: 'requested_by_user_id', type: 'uuid' })
  requestedByUserId!: string;

  @Column({ type: 'varchar', length: 300 })
  reason!: string;

  @Column({ name: 'approved_by_user_id', type: 'uuid', nullable: true })
  approvedByUserId!: string | null;

  @Column({ name: 'approved_at', type: 'timestamptz', nullable: true })
  approvedAt!: Date | null;

  @Column({ name: 'expires_at', type: 'timestamptz', nullable: true })
  expiresAt!: Date | null;

  // Who approved, rejected or revoked it, and when.
  @Column({ name: 'decided_by_user_id', type: 'uuid', nullable: true })
  decidedByUserId!: string | null;

  @Column({ name: 'decided_at', type: 'timestamptz', nullable: true })
  decidedAt!: Date | null;

  @Column({ name: 'decision_note', type: 'varchar', length: 300, nullable: true })
  decisionNote!: string | null;
}

// The stage of a class in a term. Set by the DOS. No row means mot.
@Entity('report_stages')
@Unique(['schoolId', 'classId', 'termId'])
export class ReportStage extends TenantBase {
  @Column({ name: 'class_id', type: 'uuid' })
  classId!: string;

  @Column({ name: 'term_id', type: 'uuid' })
  termId!: string;

  // mot | eot | closed
  @Column({ type: 'varchar', length: 8, default: 'mot' })
  stage!: string;

  @Column({ name: 'eot_opened_by_user_id', type: 'uuid', nullable: true })
  eotOpenedByUserId!: string | null;

  @Column({ name: 'eot_opened_at', type: 'timestamptz', nullable: true })
  eotOpenedAt!: Date | null;

  @Column({ name: 'eot_closed_by_user_id', type: 'uuid', nullable: true })
  eotClosedByUserId!: string | null;

  @Column({ name: 'eot_closed_at', type: 'timestamptz', nullable: true })
  eotClosedAt!: Date | null;
}

// Comments on a learner's term report. The class teacher writes one, the head teacher writes the other.
@Entity('report_comments')
@Unique(['schoolId', 'learnerId', 'termId'])
export class ReportComment extends TenantBase {
  @Column({ name: 'learner_id', type: 'uuid' })
  learnerId!: string;

  @Column({ name: 'term_id', type: 'uuid' })
  termId!: string;

  @Column({ name: 'class_teacher_comment', type: 'varchar', length: 400, nullable: true })
  classTeacherComment!: string | null;

  @Column({ name: 'head_teacher_comment', type: 'varchar', length: 400, nullable: true })
  headTeacherComment!: string | null;

  @Column({ name: 'class_teacher_comment_by', type: 'uuid', nullable: true })
  classTeacherCommentBy!: string | null;

  @Column({ name: 'head_teacher_comment_by', type: 'uuid', nullable: true })
  headTeacherCommentBy!: string | null;
}
