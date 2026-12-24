import { Column, Entity, Unique } from 'typeorm';
import { TenantBase } from '../../common/base.entity';

export interface Allowance {
  name: string;
  amount: number;
}

// One salary structure per member of staff. Amounts are whole shillings (UGX).
@Entity('salary_structures')
@Unique(['schoolId', 'staffId'])
export class SalaryStructure extends TenantBase {
  @Column({ name: 'staff_id', type: 'uuid' })
  staffId!: string;

  @Column({ name: 'basic_pay', type: 'int' })
  basicPay!: number;

  @Column({ type: 'jsonb' })
  allowances!: Allowance[];

  // Monthly deduction, entered by the school (see DEFAULT_LOCAL_SERVICE_TAX in payroll.calc.ts).
  @Column({ name: 'local_service_tax', type: 'int', default: 0 })
  localServiceTax!: number;
}

// draft -> approved (locked) -> paid (final). Only a draft run can be recalculated.
@Entity('payroll_runs')
@Unique(['schoolId', 'period'])
export class PayrollRun extends TenantBase {
  // YYYY-MM. One run per month per school.
  @Column({ type: 'varchar', length: 7 })
  period!: string;

  @Column({ type: 'varchar', length: 10, default: 'draft' })
  status!: 'draft' | 'approved' | 'paid';

  @Column({ type: 'int', default: 0 })
  headcount!: number;

  @Column({ name: 'gross_total', type: 'int', default: 0 })
  grossTotal!: number;

  @Column({ name: 'nssf_employee_total', type: 'int', default: 0 })
  nssfEmployeeTotal!: number;

  @Column({ name: 'nssf_employer_total', type: 'int', default: 0 })
  nssfEmployerTotal!: number;

  @Column({ name: 'paye_total', type: 'int', default: 0 })
  payeTotal!: number;

  @Column({ name: 'local_service_tax_total', type: 'int', default: 0 })
  localServiceTaxTotal!: number;

  @Column({ name: 'net_total', type: 'int', default: 0 })
  netTotal!: number;

  @Column({ name: 'created_by_user_id', type: 'uuid', nullable: true })
  createdByUserId!: string | null;

  @Column({ name: 'approved_by_user_id', type: 'uuid', nullable: true })
  approvedByUserId!: string | null;

  @Column({ name: 'approved_at', type: 'timestamptz', nullable: true })
  approvedAt!: Date | null;

  @Column({ name: 'paid_by_user_id', type: 'uuid', nullable: true })
  paidByUserId!: string | null;

  @Column({ name: 'paid_at', type: 'timestamptz', nullable: true })
  paidAt!: Date | null;

  @Column({ name: 'paid_reference', type: 'varchar', length: 120, nullable: true })
  paidReference!: string | null;
}

// One line per staff member per run. The figures and the name are copied in when the run is made,
// so a later change to a salary or a name does not change a run that already exists.
@Entity('payroll_lines')
@Unique(['schoolId', 'runId', 'staffId'])
export class PayrollLine extends TenantBase {
  @Column({ name: 'run_id', type: 'uuid' })
  runId!: string;

  @Column({ name: 'staff_id', type: 'uuid' })
  staffId!: string;

  @Column({ name: 'staff_no', type: 'varchar', length: 24 })
  staffNo!: string;

  @Column({ name: 'staff_name', type: 'varchar', length: 120 })
  staffName!: string;

  @Column({ name: 'basic_pay', type: 'int' })
  basicPay!: number;

  @Column({ type: 'jsonb' })
  allowances!: Allowance[];

  @Column({ type: 'int' })
  gross!: number;

  @Column({ name: 'nssf_employee', type: 'int' })
  nssfEmployee!: number;

  @Column({ name: 'nssf_employer', type: 'int' })
  nssfEmployer!: number;

  @Column({ name: 'taxable_income', type: 'int' })
  taxableIncome!: number;

  @Column({ type: 'int' })
  paye!: number;

  @Column({ name: 'local_service_tax', type: 'int' })
  localServiceTax!: number;

  @Column({ name: 'net_pay', type: 'int' })
  netPay!: number;
}
