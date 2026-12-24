import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import { AuditService } from '../../common/audit/audit.service';
import { Actor } from '../../common/decorators';
import { renderPdf, watermark } from '../../common/pdf';
import { Perm, requirePermission } from '../../common/permissions';
import { StaffMember } from '../hr/hr.entities';
import { MessagingService } from '../messaging/messaging.service';
import { SchoolService } from '../school/school.service';
import { computePayslip, MAX_MONEY, periodBounds } from './payroll.calc';
import { Allowance, PayrollLine, PayrollRun, SalaryStructure } from './payroll.entities';
import { PayDto, PayrollShareDto, RunDto, SalaryDto } from './payroll.dto';

const isUnique = (e: unknown) => (e as { code?: string }).code === '23505';
// Postgres int columns hold up to this value. Run totals are checked against it.
const INT_MAX = 2_147_483_647;
const REDACTED = '[redacted]';
const SALARY_FIELDS = ['basicPay', 'allowances', 'localServiceTax'] as const;

type LineInput = Omit<PayrollLine, 'id' | 'createdAt' | 'updatedAt' | 'runId'>;

const sumAmounts = (list: { amount: number }[]) => list.reduce((s, a) => s + a.amount, 0);

// Money text for printed pages: 1,234,567. Whole shillings only.
const money = (n: number) => n.toLocaleString('en-US');

function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? '' : String(v);
  // A cell that starts with a formula character could run as a formula in a spreadsheet, so it is prefixed.
  if (/^[=+\-@]/.test(s)) s = `'${s}`;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// Trims allowance names and drops blank ones. Amounts are already whole shillings from the DTO.
function cleanAllowances(list: { name: string; amount: number }[]): Allowance[] {
  return list.filter((a) => a.name.trim() !== '').map((a) => ({ name: a.name.trim(), amount: a.amount }));
}

function totals(lines: LineInput[]) {
  const sum = (pick: (l: LineInput) => number) => lines.reduce((s, l) => s + pick(l), 0);
  const out = {
    headcount: lines.length,
    grossTotal: sum((l) => l.gross),
    nssfEmployeeTotal: sum((l) => l.nssfEmployee),
    nssfEmployerTotal: sum((l) => l.nssfEmployer),
    payeTotal: sum((l) => l.paye),
    localServiceTaxTotal: sum((l) => l.localServiceTax),
    netTotal: sum((l) => l.netPay),
  };
  for (const [key, value] of Object.entries(out)) {
    if (value > INT_MAX) throw new BadRequestException(`The payroll total for ${key} is too large to store`);
  }
  return out;
}

function salaryView(s: SalaryStructure | null) {
  return s ? { basicPay: s.basicPay, allowances: s.allowances, localServiceTax: s.localServiceTax } : null;
}

@Injectable()
export class PayrollService {
  constructor(
    @InjectRepository(SalaryStructure) private readonly salaries: Repository<SalaryStructure>,
    @InjectRepository(PayrollRun) private readonly runs: Repository<PayrollRun>,
    @InjectRepository(PayrollLine) private readonly lines: Repository<PayrollLine>,
    @InjectRepository(StaffMember) private readonly staff: Repository<StaffMember>,
    private readonly school: SchoolService,
    private readonly audit: AuditService,
    private readonly messaging: MessagingService,
  ) {}

  // Every member of staff with their salary, if one is set. Salaries are sensitive, so the list is logged.
  async listSalaries(actor: Actor) {
    requirePermission(actor, Perm.payroll.view);
    const [people, structures] = await Promise.all([
      this.staff.find({ where: { schoolId: actor.schoolId }, order: { fullName: 'ASC' } }),
      this.salaries.find({ where: { schoolId: actor.schoolId } }),
    ]);
    const byStaff = new Map(structures.map((s) => [s.staffId, s]));
    await this.audit.record(actor, { action: 'read', table: 'salary_structures', recordId: null, newValue: { rows: structures.length } });
    return people.map((p) => ({
      staffId: p.id,
      staffNo: p.staffNo,
      staffName: p.fullName,
      endDate: p.endDate,
      salary: salaryView(byStaff.get(p.id) ?? null),
    }));
  }

  async getSalary(actor: Actor, staffId: string) {
    requirePermission(actor, Perm.payroll.view);
    const person = await this.findStaff(actor.schoolId, staffId);
    const row = await this.salaries.findOne({ where: { schoolId: actor.schoolId, staffId } });
    await this.audit.record(actor, { action: 'read', table: 'salary_structures', recordId: row?.id ?? null, newValue: { staffId } });
    return { staffId, staffNo: person.staffNo, staffName: person.fullName, salary: salaryView(row) };
  }

  // Sets the salary structure. Each run keeps the figures it was made with, so this change only shows in runs made after it.
  // The audit log records which fields changed, never the amounts.
  async upsertSalary(actor: Actor, staffId: string, dto: SalaryDto) {
    requirePermission(actor, Perm.payroll.edit);
    const person = await this.findStaff(actor.schoolId, staffId);
    const allowances = cleanAllowances(dto.allowances ?? []);
    const localServiceTax = dto.localServiceTax ?? 0;
    if (dto.basicPay + sumAmounts(allowances) > MAX_MONEY) {
      throw new BadRequestException(`Basic pay and allowances together cannot be more than UGX ${money(MAX_MONEY)} a month`);
    }
    try {
      return await this.salaries.manager.transaction(async (m) => {
        const repo = m.getRepository(SalaryStructure);
        const existing = await repo.findOne({ where: { schoolId: actor.schoolId, staffId: person.id }, lock: { mode: 'pessimistic_write' } });
        const before = existing ? { basicPay: existing.basicPay, allowances: existing.allowances, localServiceTax: existing.localServiceTax } : null;
        const row = existing ?? repo.create({ schoolId: actor.schoolId, staffId: person.id });
        row.basicPay = dto.basicPay;
        row.allowances = allowances;
        row.localServiceTax = localServiceTax;
        const after = { basicPay: row.basicPay, allowances: row.allowances, localServiceTax: row.localServiceTax };
        const changed = SALARY_FIELDS.filter((k) => !before || JSON.stringify(before[k]) !== JSON.stringify(after[k]));
        const reply = (s: SalaryStructure) => ({ staffId: person.id, staffNo: person.staffNo, staffName: person.fullName, salary: salaryView(s) });
        if (existing && changed.length === 0) return reply(existing);
        const saved = await repo.save(row);
        await this.audit.record(
          actor,
          { action: existing ? 'update' : 'create', table: 'salary_structures', recordId: saved.id, newValue: { staffId: person.id, fieldsChanged: changed, amounts: REDACTED } },
          m,
        );
        return reply(saved);
      });
    } catch (e) {
      if (isUnique(e)) throw new ConflictException('This salary was just changed by someone else. Try again.');
      throw e;
    }
  }

  async listRuns(actor: Actor) {
    requirePermission(actor, Perm.payroll.view);
    return this.runs.find({ where: { schoolId: actor.schoolId }, order: { period: 'DESC' }, take: 60 });
  }

  // A run with its lines. The lines hold pay, so each look is logged.
  async getRun(actor: Actor, id: string) {
    requirePermission(actor, Perm.payroll.view);
    const run = await this.findRun(actor.schoolId, id);
    const lines = await this.lines.find({ where: { schoolId: actor.schoolId, runId: id }, order: { staffName: 'ASC' } });
    await this.audit.record(actor, { action: 'read', table: 'payroll_runs', recordId: id, newValue: { lines: lines.length } });
    return { ...run, lines };
  }

  // Makes a draft run for a month. Everyone employed at any point in that month who has a salary is paid the full month.
  // Staff without a salary are returned in `skipped` so the bursar can set one. No pro-rating is done.
  async createRun(actor: Actor, dto: RunDto) {
    requirePermission(actor, Perm.payroll.edit);
    try {
      return await this.runs.manager.transaction(async (m) => {
        const repo = m.getRepository(PayrollRun);
        if (await repo.exist({ where: { schoolId: actor.schoolId, period: dto.period } })) {
          throw new ConflictException(`A payroll run for ${dto.period} already exists. Recalculate it instead.`);
        }
        const { lines, skipped } = await this.buildLines(m, actor.schoolId, dto.period);
        if (lines.length === 0) throw new BadRequestException(`No one employed in ${dto.period} has a salary set`);
        const run = await repo.save(repo.create({ schoolId: actor.schoolId, period: dto.period, status: 'draft', createdByUserId: actor.userId, ...totals(lines) }));
        await m.getRepository(PayrollLine).insert(lines.map((l) => ({ ...l, schoolId: actor.schoolId, runId: run.id })));
        await this.audit.record(actor, { action: 'create', table: 'payroll_runs', recordId: run.id, newValue: { period: dto.period, headcount: lines.length } }, m);
        return { run, skipped };
      });
    } catch (e) {
      if (isUnique(e)) throw new ConflictException(`A payroll run for ${dto.period} already exists`);
      throw e;
    }
  }

  // Only a draft run can be recalculated. The lines are rebuilt from the salaries as they are now.
  async recalculateRun(actor: Actor, id: string) {
    requirePermission(actor, Perm.payroll.edit);
    return this.runs.manager.transaction(async (m) => {
      const run = await this.lockRun(m, actor.schoolId, id);
      if (run.status !== 'draft') throw new ConflictException('Only a draft run can be recalculated');
      const { lines, skipped } = await this.buildLines(m, actor.schoolId, run.period);
      if (lines.length === 0) throw new BadRequestException(`No one employed in ${run.period} has a salary set`);
      const oldHeadcount = run.headcount;
      await m.getRepository(PayrollLine).delete({ schoolId: actor.schoolId, runId: run.id });
      await m.getRepository(PayrollLine).insert(lines.map((l) => ({ ...l, schoolId: actor.schoolId, runId: run.id })));
      Object.assign(run, totals(lines));
      const saved = await m.getRepository(PayrollRun).save(run);
      await this.audit.record(actor, { action: 'update', table: 'payroll_runs', recordId: id, oldValue: { headcount: oldHeadcount }, newValue: { headcount: lines.length, recalculated: true } }, m);
      return { run: saved, skipped };
    });
  }

  // Head teacher only (RESTRICTED). The person who prepared the run cannot approve it. Once approved, the run is locked.
  async approveRun(actor: Actor, id: string): Promise<PayrollRun> {
    requirePermission(actor, Perm.payroll.approve);
    return this.runs.manager.transaction(async (m) => {
      const run = await this.lockRun(m, actor.schoolId, id);
      if (run.status !== 'draft') throw new ConflictException(`This run is already ${run.status}`);
      if (run.createdByUserId === actor.userId) throw new ForbiddenException('The person who prepared this payroll run cannot approve it');
      if (run.headcount === 0) throw new ConflictException('This run has no one on it');
      run.status = 'approved';
      run.approvedByUserId = actor.userId;
      run.approvedAt = new Date();
      const saved = await m.getRepository(PayrollRun).save(run);
      await this.audit.record(actor, { action: 'approve', table: 'payroll_runs', recordId: id, oldValue: { status: 'draft' }, newValue: { status: 'approved' } }, m);
      return saved;
    });
  }

  // Bursar or head teacher (RESTRICTED). Only an approved run is paid, and the person who approved it cannot pay it.
  async payRun(actor: Actor, id: string, dto: PayDto): Promise<PayrollRun> {
    requirePermission(actor, Perm.payroll.pay);
    return this.runs.manager.transaction(async (m) => {
      const run = await this.lockRun(m, actor.schoolId, id);
      if (run.status === 'draft') throw new ConflictException('Approve the run before it is paid');
      if (run.status === 'paid') throw new ConflictException('This run is already paid');
      if (run.approvedByUserId === actor.userId) throw new ForbiddenException('The person who approved this payroll run cannot pay it');
      run.status = 'paid';
      run.paidByUserId = actor.userId;
      run.paidAt = new Date();
      run.paidReference = dto.paidReference;
      const saved = await m.getRepository(PayrollRun).save(run);
      await this.audit.record(actor, { action: 'pay', table: 'payroll_runs', recordId: id, oldValue: { status: 'approved' }, newValue: { status: 'paid', reference: dto.paidReference } }, m);
      return saved;
    });
  }

  // Save = the run as a CSV for the bank or the file. Logged, like every export.
  async runCsv(actor: Actor, id: string): Promise<string> {
    requirePermission(actor, Perm.payroll.save);
    const run = await this.findRun(actor.schoolId, id);
    const rows = await this.lines.find({ where: { schoolId: actor.schoolId, runId: id }, order: { staffName: 'ASC' } });
    const header = ['staff_no', 'staff_name', 'basic_pay', 'allowances', 'gross', 'nssf_employee', 'paye', 'local_service_tax', 'net_pay'];
    const body = rows.map((r) =>
      [r.staffNo, r.staffName, r.basicPay, sumAmounts(r.allowances), r.gross, r.nssfEmployee, r.paye, r.localServiceTax, r.netPay].map(csvCell).join(','),
    );
    await this.audit.record(actor, { action: 'generate', table: 'payroll_runs', recordId: id, newValue: { save: 'csv', period: run.period, rows: rows.length } });
    return [header.join(','), ...body].join('\n');
  }

  // The payroll register for a run: one line per person, with the totals at the foot.
  async runPdf(actor: Actor, id: string): Promise<Buffer> {
    requirePermission(actor, Perm.payroll.print);
    const run = await this.findRun(actor.schoolId, id);
    const rows = await this.lines.find({ where: { schoolId: actor.schoolId, runId: id }, order: { staffName: 'ASC' } });
    const { name } = await this.school.getSchool(actor.schoolId);
    await this.audit.record(actor, { action: 'read', table: 'payroll_runs', recordId: id, newValue: { print: 'register', rows: rows.length } });
    const cols = [
      { label: 'Staff no', width: 58, value: (r: PayrollLine) => r.staffNo, right: false },
      { label: 'Name', width: 120, value: (r: PayrollLine) => r.staffName, right: false },
      { label: 'Gross', width: 70, value: (r: PayrollLine) => money(r.gross), right: true },
      { label: 'NSSF', width: 60, value: (r: PayrollLine) => money(r.nssfEmployee), right: true },
      { label: 'PAYE', width: 60, value: (r: PayrollLine) => money(r.paye), right: true },
      { label: 'LST', width: 50, value: (r: PayrollLine) => money(r.localServiceTax), right: true },
      { label: 'Net pay', width: 77, value: (r: PayrollLine) => money(r.netPay), right: true },
    ];
    const t = totals(rows);
    return renderPdf((doc) => {
      if (run.status === 'draft') watermark(doc, 'DRAFT');
      doc.fontSize(14).font('Helvetica-Bold').text(name, { align: 'center' });
      doc.fontSize(11).text(`Payroll register for ${run.period} (${run.status})`, { align: 'center' });
      doc.moveDown();
      let y = doc.y;
      const row = (values: string[], bold: boolean) => {
        doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8);
        let x = 50;
        cols.forEach((c, i) => {
          doc.text(values[i], x, y, { width: c.width - 6, lineBreak: false, ellipsis: true, align: c.right ? 'right' : 'left' });
          x += c.width;
        });
        y += 16;
      };
      row(cols.map((c) => c.label), true);
      for (const r of rows) {
        if (y > 740) {
          doc.addPage();
          y = 50;
          row(cols.map((c) => c.label), true);
        }
        row(cols.map((c) => c.value(r)), false);
      }
      if (y > 740) {
        doc.addPage();
        y = 50;
      }
      row(['', 'Totals', money(t.grossTotal), money(t.nssfEmployeeTotal), money(t.payeTotal), money(t.localServiceTaxTotal), money(t.netTotal)], true);
      doc.font('Helvetica').fontSize(8).text('NSSF employer share is a cost to the school and is not in the staff totals above.', 50, y + 16);
    });
  }

  // One payslip. The figures are the ones the run was made with.
  async payslipPdf(actor: Actor, runId: string, lineId: string): Promise<Buffer> {
    requirePermission(actor, Perm.payroll.print);
    const run = await this.findRun(actor.schoolId, runId);
    const line = await this.lines.findOne({ where: { id: lineId, runId, schoolId: actor.schoolId } });
    if (!line) throw new NotFoundException('Payslip not found');
    const { name } = await this.school.getSchool(actor.schoolId);
    await this.audit.record(actor, { action: 'read', table: 'payroll_lines', recordId: lineId, newValue: { print: 'payslip', period: run.period } });
    return renderPdf((doc) => {
      if (run.status === 'draft') watermark(doc, 'DRAFT');
      doc.fontSize(14).font('Helvetica-Bold').text(name, { align: 'center' });
      doc.fontSize(11).text(`Payslip for ${run.period}`, { align: 'center' });
      doc.moveDown();
      doc.font('Helvetica').fontSize(10).text(`Staff no: ${line.staffNo}`);
      doc.text(`Name: ${line.staffName}`);
      doc.moveDown();
      const amount = (label: string, value: number, bold = false) => {
        const y = doc.y;
        doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(10);
        doc.text(label, 50, y, { width: 300 });
        doc.text(`UGX ${money(value)}`, 350, y, { width: 195, align: 'right' });
        doc.moveDown(0.6);
      };
      amount('Basic pay', line.basicPay);
      for (const a of line.allowances) amount(a.name, a.amount);
      amount('Gross pay', line.gross, true);
      doc.moveDown(0.4);
      amount('NSSF (employee)', line.nssfEmployee);
      amount('PAYE', line.paye);
      amount('Local service tax', line.localServiceTax);
      amount('Net pay', line.netPay, true);
      doc.moveDown();
      doc.font('Helvetica').fontSize(8).text(`For information: employer NSSF on this pay is UGX ${money(line.nssfEmployer)}. It is a cost to the school.`);
    });
  }

  // Share = a note to other roles through the messaging module. No SMS or email is sent here.
  shareNote(actor: Actor, dto: PayrollShareDto) {
    return this.messaging.share(actor, { page: 'payroll', recordId: dto.recordId, toRoles: dto.toRoles, title: dto.title, body: dto.body });
  }

  // Builds the lines for a month. Anyone employed on any day of the month counts. Staff without a salary are skipped and listed.
  private async buildLines(m: EntityManager, schoolId: string, period: string): Promise<{ lines: LineInput[]; skipped: { staffNo: string; fullName: string }[] }> {
    const { first, last } = periodBounds(period);
    const people = await m.getRepository(StaffMember).find({ where: { schoolId } });
    const employed = people.filter((p) => p.startDate <= last && (p.endDate === null || p.endDate >= first));
    const structures = employed.length
      ? await m.getRepository(SalaryStructure).find({ where: { schoolId, staffId: In(employed.map((p) => p.id)) } })
      : [];
    const byStaff = new Map(structures.map((s) => [s.staffId, s]));
    const lines: LineInput[] = [];
    const skipped: { staffNo: string; fullName: string }[] = [];
    for (const p of employed) {
      const s = byStaff.get(p.id);
      if (!s) {
        skipped.push({ staffNo: p.staffNo, fullName: p.fullName });
        continue;
      }
      const figures = computePayslip({ basicPay: s.basicPay, allowances: s.allowances, localServiceTax: s.localServiceTax });
      lines.push({
        schoolId,
        staffId: p.id,
        staffNo: p.staffNo,
        staffName: p.fullName,
        basicPay: figures.basicPay,
        allowances: s.allowances,
        gross: figures.gross,
        nssfEmployee: figures.nssfEmployee,
        nssfEmployer: figures.nssfEmployer,
        taxableIncome: figures.taxableIncome,
        paye: figures.paye,
        localServiceTax: figures.localServiceTax,
        netPay: figures.netPay,
      });
    }
    return { lines, skipped };
  }

  private async lockRun(m: EntityManager, schoolId: string, id: string): Promise<PayrollRun> {
    // The row is locked, so two changes to one run at once cannot both succeed.
    const run = await m.getRepository(PayrollRun).findOne({ where: { id, schoolId }, lock: { mode: 'pessimistic_write' } });
    if (!run) throw new NotFoundException('Payroll run not found');
    return run;
  }

  private async findRun(schoolId: string, id: string): Promise<PayrollRun> {
    const run = await this.runs.findOne({ where: { id, schoolId } });
    if (!run) throw new NotFoundException('Payroll run not found');
    return run;
  }

  private async findStaff(schoolId: string, id: string): Promise<StaffMember> {
    const row = await this.staff.findOne({ where: { id, schoolId } });
    if (!row) throw new NotFoundException('Staff member not found');
    return row;
  }
}
