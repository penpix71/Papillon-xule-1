import { Column, Entity, Unique } from 'typeorm';
import { TenantBase } from '../../common/base.entity';

// submitted -> bursar_approved (awaits head, when amount >= threshold) -> approved -> paid
// Side paths: returned (back to submitter, who may resubmit), rejected (final).
@Entity('expenses')
@Unique(['schoolId', 'expenseNo'])
export class Expense extends TenantBase {
  @Column({ name: 'expense_no', type: 'varchar', length: 24 })
  expenseNo!: string;

  @Column({ type: 'varchar', length: 200 })
  description!: string;

  @Column({ type: 'varchar', length: 20 })
  category!: string;

  @Column({ type: 'int' })
  amount!: number;

  @Column({ name: 'submitted_by_user_id', type: 'uuid' })
  submittedByUserId!: string;

  @Column({ name: 'submitted_by_name', type: 'varchar', length: 80 })
  submittedByName!: string;

  @Column({ type: 'varchar', length: 16, default: 'submitted' })
  status!: 'submitted' | 'bursar_approved' | 'approved' | 'paid' | 'returned' | 'rejected';

  @Column({ name: 'receipt_path', type: 'varchar', length: 300, nullable: true })
  receiptPath!: string | null;

  @Column({ name: 'receipt_name', type: 'varchar', length: 200, nullable: true })
  receiptName!: string | null;

  @Column({ name: 'reason', type: 'text', nullable: true })
  reason!: string | null;

  @Column({ name: 'bursar_approved_by_user_id', type: 'uuid', nullable: true })
  bursarApprovedByUserId!: string | null;

  @Column({ name: 'head_approved_by_user_id', type: 'uuid', nullable: true })
  headApprovedByUserId!: string | null;

  @Column({ name: 'paid_by_user_id', type: 'uuid', nullable: true })
  paidByUserId!: string | null;

  @Column({ name: 'paid_reference', type: 'varchar', length: 120, nullable: true })
  paidReference!: string | null;

  @Column({ name: 'paid_at', type: 'timestamptz', nullable: true })
  paidAt!: Date | null;
}
