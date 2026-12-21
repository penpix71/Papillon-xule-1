import { Column, Entity, Unique } from 'typeorm';
import { TenantBase } from '../../common/base.entity';

export interface FeeItem {
  name: string;
  amount: number;
}

// Amounts are whole shillings (UGX), so integers are exact.
@Entity('fee_structures')
@Unique(['schoolId', 'termId', 'level', 'boarding'])
export class FeeStructure extends TenantBase {
  @Column({ name: 'term_id', type: 'uuid' })
  termId!: string;

  @Column({ type: 'varchar', length: 12 })
  level!: string;

  @Column({ type: 'boolean', default: false })
  boarding!: boolean;

  @Column({ type: 'jsonb' })
  items!: FeeItem[];

  @Column({ type: 'int' })
  total!: number;
}

@Entity('invoices')
@Unique(['schoolId', 'learnerId', 'termId'])
export class Invoice extends TenantBase {
  @Column({ name: 'learner_id', type: 'uuid' })
  learnerId!: string;

  @Column({ name: 'term_id', type: 'uuid' })
  termId!: string;

  @Column({ name: 'invoice_no', type: 'varchar', length: 24 })
  invoiceNo!: string;

  @Column({ type: 'jsonb' })
  items!: FeeItem[];

  @Column({ name: 'amount_due', type: 'int' })
  amountDue!: number;

  @Column({ name: 'amount_paid', type: 'int', default: 0 })
  amountPaid!: number;

  @Column({ name: 'due_on', type: 'date', nullable: true })
  dueOn!: string | null;

  // unpaid, partial, paid
  @Column({ type: 'varchar', length: 10, default: 'unpaid' })
  status!: 'unpaid' | 'partial' | 'paid';
}

// Every payment has a receipt number. A payment with a reference is unique per school and method
// (partial index created in database.bootstrap.ts), so a repeated mobile money callback never double-counts.
@Entity('payments')
export class Payment extends TenantBase {
  @Column({ name: 'invoice_id', type: 'uuid' })
  invoiceId!: string;

  @Column({ name: 'learner_id', type: 'uuid' })
  learnerId!: string;

  @Column({ name: 'receipt_no', type: 'varchar', length: 24 })
  receiptNo!: string;

  @Column({ type: 'int' })
  amount!: number;

  @Column({ type: 'varchar', length: 16 })
  method!: string;

  @Column({ type: 'varchar', length: 120, nullable: true })
  reference!: string | null;

  @Column({ name: 'payer_name', type: 'varchar', length: 80, nullable: true })
  payerName!: string | null;

  @Column({ type: 'text', nullable: true })
  note!: string | null;

  @Column({ name: 'recorded_by_user_id', type: 'uuid', nullable: true })
  recordedByUserId!: string | null;

  @Column({ name: 'recorded_by_name', type: 'varchar', length: 80 })
  recordedByName!: string;
}
