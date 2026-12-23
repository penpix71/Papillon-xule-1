import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AuditService } from '../../common/audit/audit.service';
import { nextCounter, padNumber } from '../../common/counter';
import { Actor } from '../../common/decorators';
import { renderPdf } from '../../common/pdf';
import { Perm, requirePermission } from '../../common/permissions';
import { yearOf } from '../../common/util';
import { SchoolService } from '../school/school.service';
import { BillingService } from '../billing/billing.service';
import { Learner } from '../learners/learner.entities';
import { FeeStructure, Invoice, Payment } from './fee.entities';
import { GenerateInvoicesDto, MobileMoneyCallbackDto, RecordPaymentDto, UpsertStructureDto } from './dto';

const NEEDS_REFERENCE = ['bank_slip', 'mtn_momo', 'airtel_money'];
const isUnique = (e: unknown) => (e as { code?: string }).code === '23505';

// While the school is frozen, balances and payment status are held back until the subscription is cleared.
// The invoice amounts stay visible; only what has been paid, and so the balance, is held.
function holdBalance(r: { amountDue: number; amountPaid: number }, frozen: boolean) {
  return frozen ? { balance: null, amountPaid: null, status: 'held', balanceHeld: true } : { balance: r.amountDue - r.amountPaid };
}

// The actor for callbacks from the mobile money providers. It has no user, so audit rows show no user id.
export function systemActor(schoolId: string, name: string, ip: string | null): Actor {
  return { userId: null as unknown as string, schoolId, name, roles: [], permissions: [], ip };
}

@Injectable()
export class FeesService {
  constructor(
    @InjectRepository(FeeStructure) private readonly structures: Repository<FeeStructure>,
    @InjectRepository(Invoice) private readonly invoices: Repository<Invoice>,
    @InjectRepository(Payment) private readonly payments: Repository<Payment>,
    @InjectRepository(Learner) private readonly learners: Repository<Learner>,
    private readonly school: SchoolService,
    private readonly audit: AuditService,
    private readonly billing: BillingService,
  ) {}

  async listStructures(actor: Actor, termId?: string) {
    requirePermission(actor, Perm.fees.view);
    return this.structures.find({ where: termId ? { schoolId: actor.schoolId, termId } : { schoolId: actor.schoolId }, order: { level: 'ASC' } });
  }

  async upsertStructure(actor: Actor, dto: UpsertStructureDto) {
    requirePermission(actor, Perm.fees.edit);
    const terms = await this.school.listTerms(actor.schoolId);
    if (!terms.some((t) => t.id === dto.termId)) throw new BadRequestException('Term not found for this school');
    const boarding = dto.boarding ?? false;
    const total = dto.items.reduce((s, i) => s + i.amount, 0);
    const existing = await this.structures.findOne({ where: { schoolId: actor.schoolId, termId: dto.termId, level: dto.level, boarding } });
    const before = existing ? { items: existing.items, total: existing.total } : null;
    const row = existing ?? this.structures.create({ schoolId: actor.schoolId, termId: dto.termId, level: dto.level, boarding });
    row.items = dto.items;
    row.total = total;
    const saved = await this.structures.save(row);
    await this.audit.record(actor, { action: existing ? 'update' : 'create', table: 'fee_structures', recordId: saved.id, oldValue: before, newValue: { items: dto.items, total } });
    return saved;
  }

  // Creates one invoice per active learner in the class. Learners who already have one are skipped, so it is safe to run twice.
  async generateInvoices(actor: Actor, dto: GenerateInvoicesDto) {
    requirePermission(actor, Perm.fees.edit);
    const cls = await this.school.getClass(actor.schoolId, dto.classId);
    const term = (await this.school.listTerms(actor.schoolId)).find((t) => t.id === dto.termId);
    if (!term) throw new BadRequestException('Term not found for this school');
    const year = yearOf(term.startsOn);
    const pupils = await this.learners.find({ where: { schoolId: actor.schoolId, classId: dto.classId, status: 'active' } });
    if (pupils.length === 0) throw new BadRequestException(`${cls.name} has no active learners to invoice.`);
    const structures = await this.structures.find({ where: { schoolId: actor.schoolId, termId: dto.termId, level: cls.level } });

    // Fee structures are set per term. Without one for this level, nothing can be invoiced, so say so plainly.
    const needsDay = pupils.some((p) => !p.boarding) && !structures.some((s) => !s.boarding);
    const needsBoarding = pupils.some((p) => p.boarding) && !structures.some((s) => s.boarding);
    if (needsDay || needsBoarding) {
      const kinds = [needsDay ? 'day' : null, needsBoarding ? 'boarding' : null].filter(Boolean).join(' and ');
      throw new BadRequestException(
        `No ${kinds} fee structure for ${cls.level} in ${term.name}. Set it under Settings > Fee structures for ${term.name}, then generate again.`,
      );
    }

    let created = 0;
    const skipped: { learnerId: string; reason: string }[] = [];
    await this.invoices.manager.transaction(async (m) => {
      const repo = m.getRepository(Invoice);
      for (const p of pupils) {
        const existing = await repo.findOne({ where: { schoolId: actor.schoolId, learnerId: p.id, termId: dto.termId } });
        if (existing) {
          skipped.push({ learnerId: p.id, reason: 'already invoiced' });
          continue;
        }
        const s = structures.find((x) => x.boarding === p.boarding);
        if (!s) {
          skipped.push({ learnerId: p.id, reason: `no fee structure for ${cls.level} ${p.boarding ? 'boarding' : 'day'}` });
          continue;
        }
        const seq = await nextCounter(m, actor.schoolId, `inv:${year}`);
        await repo.save(
          repo.create({
            schoolId: actor.schoolId,
            learnerId: p.id,
            termId: dto.termId,
            invoiceNo: `INV/${year}/${padNumber(seq, 4)}`,
            items: s.items,
            amountDue: s.total,
            amountPaid: 0,
            dueOn: dto.dueOn ?? null,
            status: 'unpaid',
          }),
        );
        created += 1;
      }
      await this.audit.record(actor, { action: 'create', table: 'invoices', recordId: dto.classId, newValue: { termId: dto.termId, created, skipped: skipped.length } }, m);
    });
    const already = skipped.filter((s) => s.reason === 'already invoiced').length;
    const missing = skipped.length - already;
    const parts = [`Created ${created} invoice${created === 1 ? '' : 's'} for ${cls.name} in ${term.name}.`];
    if (already) parts.push(`${already} already had one.`);
    if (missing) parts.push(`${missing} skipped because their fee structure is missing.`);
    return { created, skipped, message: parts.join(' ') };
  }

  async listInvoices(actor: Actor, filter: { termId?: string; classId?: string; status?: string }) {
    requirePermission(actor, Perm.fees.view);
    let learnerIds: string[] | undefined;
    if (filter.classId) {
      const pupils = await this.learners.find({ where: { schoolId: actor.schoolId, classId: filter.classId } });
      learnerIds = pupils.map((p) => p.id);
      if (learnerIds.length === 0) return [];
    }
    const rows = await this.invoices.find({
      where: {
        schoolId: actor.schoolId,
        ...(filter.termId ? { termId: filter.termId } : {}),
        ...(filter.status ? { status: filter.status as Invoice['status'] } : {}),
        ...(learnerIds ? { learnerId: In(learnerIds) } : {}),
      },
      order: { invoiceNo: 'ASC' },
    });
    const pupils = rows.length ? await this.learners.find({ where: { schoolId: actor.schoolId, id: In([...new Set(rows.map((r) => r.learnerId))]) } }) : [];
    const names = new Map(pupils.map((p) => [p.id, { name: `${p.firstName} ${p.lastName}`, admissionNo: p.admissionNo }]));
    const frozen = await this.billing.isFrozen(actor.schoolId);
    return rows.map((r) => ({ ...r, ...holdBalance(r, frozen), ...(names.get(r.learnerId) ?? { name: '', admissionNo: '' }) }));
  }

  async getInvoice(actor: Actor, id: string) {
    requirePermission(actor, Perm.fees.view);
    const inv = await this.invoices.findOne({ where: { id, schoolId: actor.schoolId } });
    if (!inv) throw new NotFoundException('Invoice not found');
    const payments = await this.payments.find({ where: { schoolId: actor.schoolId, invoiceId: id }, order: { createdAt: 'ASC' } });
    const frozen = await this.billing.isFrozen(actor.schoolId);
    return { ...inv, ...holdBalance(inv, frozen), payments };
  }

  async recordPayment(actor: Actor, dto: RecordPaymentDto) {
    requirePermission(actor, Perm.fees.record);
    if (NEEDS_REFERENCE.includes(dto.method) && !dto.reference) {
      throw new BadRequestException('Enter the bank slip or mobile money reference');
    }
    return this.postPayment(actor, dto.invoiceId, {
      amount: dto.amount,
      method: dto.method,
      reference: dto.reference ?? null,
      payerName: dto.payerName ?? null,
      note: dto.note ?? null,
    });
  }

  // Does the work without checking who is asking. Callers check permissions first.
  // A repeated (method, reference) returns the first payment and changes nothing.
  async postPayment(
    actor: Actor,
    invoiceId: string,
    input: { amount: number; method: string; reference: string | null; payerName: string | null; note: string | null },
  ): Promise<{ payment: Payment; duplicate: boolean }> {
    try {
      return await this.invoices.manager.transaction(async (m) => {
        const payRepo = m.getRepository(Payment);
        const invRepo = m.getRepository(Invoice);
        if (input.reference) {
          const dup = await payRepo.findOne({ where: { schoolId: actor.schoolId, method: input.method, reference: input.reference } });
          if (dup) return { payment: dup, duplicate: true };
        }
        const inv = await invRepo.findOne({ where: { id: invoiceId, schoolId: actor.schoolId }, lock: { mode: 'pessimistic_write' } });
        if (!inv) throw new NotFoundException('Invoice not found');
        const balance = inv.amountDue - inv.amountPaid;
        if (balance <= 0) throw new BadRequestException('This invoice is already paid');
        if (input.amount > balance) {
          throw new BadRequestException(`The payment is more than the balance of UGX ${balance.toLocaleString('en-US')}`);
        }
        const { settings } = await this.school.getSchool(actor.schoolId);
        const prefix = settings.receiptPrefix ?? 'RCT';
        const year = new Date().getFullYear();
        const seq = await nextCounter(m, actor.schoolId, `rct:${year}`);
        const payment = await payRepo.save(
          payRepo.create({
            schoolId: actor.schoolId,
            invoiceId,
            learnerId: inv.learnerId,
            receiptNo: `${prefix}/${year}/${padNumber(seq, 4)}`,
            amount: input.amount,
            method: input.method,
            reference: input.reference,
            payerName: input.payerName,
            note: input.note,
            recordedByUserId: actor.userId,
            recordedByName: actor.name,
          }),
        );
        inv.amountPaid += input.amount;
        inv.status = inv.amountPaid >= inv.amountDue ? 'paid' : 'partial';
        await invRepo.save(inv);
        await this.audit.record(
          actor,
          { action: 'pay', table: 'payments', recordId: payment.id, newValue: { invoiceId, amount: input.amount, method: input.method, reference: input.reference, receiptNo: payment.receiptNo } },
          m,
        );
        return { payment, duplicate: false };
      });
    } catch (e) {
      // Two callbacks with the same reference raced. The unique index kept one; return that one.
      if (input.reference && isUnique(e)) {
        const dup = await this.payments.findOneOrFail({ where: { schoolId: actor.schoolId, method: input.method, reference: input.reference } });
        return { payment: dup, duplicate: true };
      }
      throw e;
    }
  }

  // Mobile money calls this when the parent pays. The account is the admission number.
  async mobileMoneyCallback(provider: 'mtn_momo' | 'airtel_money', dto: MobileMoneyCallbackDto, ip: string | null) {
    const actor = systemActor(dto.schoolId, `callback ${provider}`, ip);
    const learner = await this.learners.findOne({ where: { schoolId: dto.schoolId, admissionNo: dto.account } });
    if (!learner) {
      await this.audit.record(actor, { action: 'callback', table: 'payments', recordId: dto.transactionId, newValue: { outcome: 'unmatched', reason: 'account not found' } });
      return { status: 'unmatched' };
    }
    if (dto.status !== 'SUCCESS') {
      await this.audit.record(actor, { action: 'callback', table: 'payments', recordId: dto.transactionId, newValue: { outcome: 'ignored', status: dto.status } });
      return { status: 'ignored' };
    }
    const invoice = await this.invoices.findOne({
      where: { schoolId: dto.schoolId, learnerId: learner.id, status: In(['unpaid', 'partial']) },
      order: { createdAt: 'DESC' },
    });
    if (!invoice) {
      await this.audit.record(actor, { action: 'callback', table: 'payments', recordId: dto.transactionId, newValue: { outcome: 'unmatched', reason: 'no open invoice' } });
      return { status: 'unmatched' };
    }
    try {
      const res = await this.postPayment(actor, invoice.id, {
        amount: dto.amount,
        method: provider,
        reference: dto.transactionId,
        payerName: null,
        note: 'Mobile money callback',
      });
      return { status: res.duplicate ? 'duplicate' : 'recorded', receiptNo: res.payment.receiptNo };
    } catch (e) {
      const reason = (e as Error).message;
      await this.audit.record(actor, { action: 'callback', table: 'payments', recordId: dto.transactionId, newValue: { outcome: 'rejected', reason } });
      return { status: 'rejected', reason };
    }
  }

  async listPayments(actor: Actor, filter: { learnerId?: string; termId?: string }) {
    requirePermission(actor, Perm.fees.view);
    const rows = await this.payments.find({
      where: { schoolId: actor.schoolId, ...(filter.learnerId ? { learnerId: filter.learnerId } : {}) },
      order: { createdAt: 'DESC' },
      take: 300,
    });
    if (!filter.termId) return rows;
    const invoiceIds = new Set((await this.invoices.find({ where: { schoolId: actor.schoolId, termId: filter.termId } })).map((i) => i.id));
    return rows.filter((r) => invoiceIds.has(r.invoiceId));
  }

  async receiptPdf(actor: Actor, paymentId: string): Promise<Buffer> {
    requirePermission(actor, Perm.fees.print);
    const payment = await this.payments.findOne({ where: { id: paymentId, schoolId: actor.schoolId } });
    if (!payment) throw new NotFoundException('Payment not found');
    const inv = await this.invoices.findOneOrFail({ where: { id: payment.invoiceId, schoolId: actor.schoolId } });
    const learner = await this.learners.findOne({ where: { id: payment.learnerId, schoolId: actor.schoolId } });
    const { name } = await this.school.getSchool(actor.schoolId);
    await this.audit.record(actor, { action: 'read', table: 'payments', recordId: paymentId, newValue: { print: 'receipt' } });
    return renderPdf((doc) => {
      doc.fontSize(16).font('Helvetica-Bold').text(name, { align: 'center' });
      doc.fontSize(12).text('Payment receipt', { align: 'center' });
      doc.moveDown();
      doc.font('Helvetica').fontSize(11);
      doc.text(`Receipt no: ${payment.receiptNo}`);
      doc.text(`Learner: ${learner ? `${learner.firstName} ${learner.lastName} (${learner.admissionNo})` : ''}`);
      doc.text(`Invoice: ${inv.invoiceNo}`);
      doc.text(`Amount: UGX ${payment.amount.toLocaleString('en-US')}`);
      doc.text(`Method: ${payment.method}${payment.reference ? `  Reference: ${payment.reference}` : ''}`);
      doc.text(`Balance after this payment: UGX ${(inv.amountDue - inv.amountPaid).toLocaleString('en-US')}`);
      doc.text(`Recorded by: ${payment.recordedByName}`);
    });
  }
}
