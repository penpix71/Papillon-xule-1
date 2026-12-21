import { Column, Entity, Unique } from 'typeorm';
import { TenantBase, decimalTransformer } from '../../common/base.entity';

export interface ReportLine {
  learningAreaId: string;
  code: string;
  name: string;
  percent: number;
  grade: string;
}

// draft until the head approves. A draft prints with a DRAFT watermark.
@Entity('report_cards')
@Unique(['schoolId', 'learnerId', 'termId'])
export class ReportCard extends TenantBase {
  @Column({ name: 'learner_id', type: 'uuid' })
  learnerId!: string;

  @Column({ name: 'class_id', type: 'uuid' })
  classId!: string;

  @Column({ name: 'term_id', type: 'uuid' })
  termId!: string;

  @Column({ type: 'varchar', length: 12, default: 'draft' })
  status!: 'draft' | 'approved';

  @Column({ type: 'jsonb', default: () => "'[]'" })
  lines!: ReportLine[];

  @Column({ name: 'overall_percent', type: 'numeric', precision: 5, scale: 1, transformer: decimalTransformer })
  overallPercent!: number;

  @Column({ name: 'overall_grade', type: 'varchar', length: 4 })
  overallGrade!: string;

  @Column({ type: 'int' })
  position!: number;

  @Column({ name: 'out_of', type: 'int' })
  outOf!: number;

  @Column({ name: 'class_teacher_remark', type: 'text', nullable: true })
  classTeacherRemark!: string | null;

  @Column({ name: 'head_remark', type: 'text', nullable: true })
  headRemark!: string | null;

  @Column({ name: 'approved_by_user_id', type: 'uuid', nullable: true })
  approvedByUserId!: string | null;

  @Column({ name: 'approved_at', type: 'timestamptz', nullable: true })
  approvedAt!: Date | null;
}
