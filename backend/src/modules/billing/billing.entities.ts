import { Column, Entity, Unique } from 'typeorm';
import { TenantBase } from '../../common/base.entity';

// What one school pays the application owner to use the app. One row per billed school.
// A school with no row is not billed, and nothing is restricted for it.
@Entity('school_subscriptions')
@Unique(['schoolId'])
export class SchoolSubscription extends TenantBase {
  // UGX for each billing cycle.
  @Column({ name: 'plan_amount', type: 'int' })
  planAmount!: number;

  // 1 (monthly), 3 (every three months) or 12 (yearly).
  @Column({ name: 'cycle_months', type: 'int' })
  cycleMonths!: number;

  // The start of the first cycle. Each later cycle starts this many months after the one before.
  @Column({ name: 'starts_on', type: 'date' })
  startsOn!: string;

  // The owner can give a school that is in touch more time. Null means the normal allowance.
  @Column({ name: 'grace_extended_until', type: 'date', nullable: true })
  graceExtendedUntil!: string | null;
}

// One invoice for each billing cycle, due on the cycle's start date.
@Entity('subscription_invoices')
@Unique(['schoolId', 'dueOn'])
export class SubscriptionInvoice extends TenantBase {
  @Column({ name: 'due_on', type: 'date' })
  dueOn!: string;

  @Column({ name: 'period_months', type: 'int' })
  periodMonths!: number;

  @Column({ type: 'int' })
  amount!: number;

  @Column({ name: 'amount_paid', type: 'int', default: 0 })
  amountPaid!: number;
}

// A payment from the school to the application owner. Its amount is applied to the oldest unpaid invoices first.
@Entity('subscription_payments')
@Unique(['schoolId', 'method', 'reference'])
export class SubscriptionPayment extends TenantBase {
  @Column({ type: 'int' })
  amount!: number;

  @Column({ type: 'varchar', length: 20 })
  method!: string;

  @Column({ type: 'varchar', length: 80, nullable: true })
  reference!: string | null;

  @Column({ name: 'paid_on', type: 'date' })
  paidOn!: string;

  @Column({ type: 'varchar', length: 200, nullable: true })
  note!: string | null;

  @Column({ name: 'recorded_by', type: 'varchar', length: 80 })
  recordedBy!: string;
}
