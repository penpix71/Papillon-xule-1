import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { AuditService } from '../../common/audit/audit.service';
import { Actor } from '../../common/decorators';
import { Perm } from '../../common/permissions';
import { School } from '../school/school.entities';
import { SubscriptionPaymentDto, SubscriptionTermsDto } from './billing.dto';
import { SchoolSubscription, SubscriptionInvoice, SubscriptionPayment } from './billing.entities';
import { BillingPosition, billingPosition, cycleDueOn, kampalaToday, nextDueOn } from './billing.rules';

const NEEDS_REFERENCE = ['bank_slip', 'mtn_momo', 'airtel_money'];
const isUnique = (e: unknown) => (e as { code?: string }).code === '23505';

export interface BillingStatus extends BillingPosition {
  today: string;
  nextDueOn: string | null;
  planAmount: number | null;
  cycleMonths: number | null;
  startsOn: string | null;
  graceExtendedUntil: string | null;
}

@Injectable()
export class BillingService {
  constructor(
    @InjectRepository(SchoolSubscription) private readonly subs: Repository<SchoolSubscription>,
    @InjectRepository(SubscriptionInvoice) private readonly invoices: Repository<SubscriptionInvoice>,
    @InjectRepository(SubscriptionPayment) private readonly payments: Repository<SubscriptionPayment>,
    @InjectRepository(School) private readonly schools: Repository<School>,
    private readonly audit: AuditService,
  ) {}

  // Creates an invoice for every cycle that has started and has none yet. Running it again changes nothing.
  private async issueDue(m: EntityManager, sub: SchoolSubscription, today: string): Promise<void> {
    const rows: Partial<SubscriptionInvoice>[] = [];
    for (let cycle = 0; cycleDueOn(sub.startsOn, sub.cycleMonths, cycle) <= today; cycle += 1) {
      rows.push({
        schoolId: sub.schoolId,
        dueOn: cycleDueOn(sub.startsOn, sub.cycleMonths, cycle),
        periodMonths: sub.cycleMonths,
        amount: sub.planAmount,
        amountPaid: 0,
      });
    }
    if (rows.length === 0) return;
    await m.getRepository(SubscriptionInvoice).createQueryBuilder().insert().values(rows).orIgnore().execute();
  }

  // Where the school stands today. Every check goes through here, so a payment takes effect on the next request.
  async status(schoolId: string, today = kampalaToday()): Promise<BillingStatus> {
    const sub = await this.subs.findOne({ where: { schoolId } });
    if (!sub) {
      return {
        state: 'not_billed',
        balance: 0,
        oldestDueOn: null,
        graceEnds: null,
        daysLeft: null,
        today,
        nextDueOn: null,
        planAmount: null,
        cycleMonths: null,
        startsOn: null,
        graceExtendedUntil: null,
      };
    }
    await this.issueDue(this.invoices.manager, sub, today);
    const rows = await this.invoices.find({ where: { schoolId } });
    const position = billingPosition({ today, invoices: rows, graceExtendedUntil: sub.graceExtendedUntil });
    return {
      ...position,
      today,
      nextDueOn: nextDueOn(sub.startsOn, sub.cycleMonths, today),
      planAmount: sub.planAmount,
      cycleMonths: sub.cycleMonths,
      startsOn: sub.startsOn,
      graceExtendedUntil: sub.graceExtendedUntil,
    };
  }

  async isFrozen(schoolId: string): Promise<boolean> {
    return (await this.status(schoolId)).state === 'frozen';
  }

  // What a school's own staff see. The amount owed is shown only to people who can see fees.
  async schoolView(actor: Actor): Promise<Record<string, unknown>> {
    const s = await this.status(actor.schoolId);
    const view = { state: s.state, oldestDueOn: s.oldestDueOn, graceEnds: s.graceEnds, daysLeft: s.daysLeft, nextDueOn: s.nextDueOn };
    return actor.permissions.includes(Perm.fees.view) ? { ...view, balance: s.balance } : view;
  }

  // Everything the owner needs when a school gets in touch: the position, every invoice and the latest payments.
  async adminView(schoolId: string) {
    const status = await this.status(schoolId);
    const invoices = await this.invoices.find({ where: { schoolId }, order: { dueOn: 'DESC' } });
    const payments = await this.payments.find({ where: { schoolId }, order: { paidOn: 'DESC', createdAt: 'DESC' }, take: 100 });
    return {
      status,
      invoices: invoices.map((i) => ({
        id: i.id,
        dueOn: i.dueOn,
        periodMonths: i.periodMonths,
        amount: i.amount,
        amountPaid: i.amountPaid,
        balance: i.amount - i.amountPaid,
      })),
      payments: payments.map((p) => ({
        id: p.id,
        amount: p.amount,
        method: p.method,
        reference: p.reference,
        paidOn: p.paidOn,
        note: p.note,
        recordedBy: p.recordedBy,
        createdAt: p.createdAt,
      })),
    };
  }

  // Sets the plan for a school. The plan amount and cycle apply from the next invoice; invoices already issued keep their amount.
  async setTerms(schoolId: string, actor: Actor, dto: SubscriptionTermsDto): Promise<BillingStatus> {
    await this.subs.manager.transaction((m) => this.writeTerms(m, schoolId, actor, dto));
    return this.status(schoolId);
  }

  // The same change, written inside a transaction that the caller owns. Used when a school is registered,
  // so the school, its account and its subscription are saved together or not at all.
  async writeTerms(m: EntityManager, schoolId: string, actor: Actor, dto: SubscriptionTermsDto): Promise<void> {
    await this.requireSchool(schoolId, m);
    const subs = m.getRepository(SchoolSubscription);
    const invoices = m.getRepository(SubscriptionInvoice);
    const existing = await subs.findOne({ where: { schoolId } });
    if (existing && dto.startsOn !== existing.startsOn && (await invoices.count({ where: { schoolId } })) > 0) {
      throw new BadRequestException('The start date cannot change once an invoice exists. Change the plan amount or the cycle instead.');
    }
    const before = existing ? { planAmount: existing.planAmount, cycleMonths: existing.cycleMonths, startsOn: existing.startsOn } : null;
    const row = existing ?? subs.create({ schoolId });
    row.planAmount = dto.planAmount;
    row.cycleMonths = dto.cycleMonths;
    row.startsOn = dto.startsOn;
    const saved = await subs.save(row);
    await this.issueDue(m, saved, kampalaToday());
    await this.audit.record(
      actor,
      {
        action: existing ? 'update' : 'create',
        table: 'school_subscriptions',
        recordId: saved.id,
        oldValue: before,
        newValue: { planAmount: dto.planAmount, cycleMonths: dto.cycleMonths, startsOn: dto.startsOn },
      },
      m,
    );
  }

  // Records a payment and applies it to the oldest unpaid invoices first. A payment cannot be more than the balance.
  // A repeated (method, reference) returns the first payment and changes nothing.
  async recordPayment(schoolId: string, actor: Actor, dto: SubscriptionPaymentDto): Promise<{ payment: SubscriptionPayment; duplicate: boolean }> {
    await this.requireSchool(schoolId);
    const sub = await this.subs.findOne({ where: { schoolId } });
    if (!sub) throw new BadRequestException('Set this school’s subscription before recording a payment.');
    if (NEEDS_REFERENCE.includes(dto.method) && !dto.reference) {
      throw new BadRequestException('Enter the bank slip or mobile money reference.');
    }
    const today = kampalaToday();
    if (dto.paidOn && dto.paidOn > today) throw new BadRequestException('The payment date cannot be in the future.');
    if (dto.reference) {
      const dup = await this.payments.findOne({ where: { schoolId, method: dto.method, reference: dto.reference } });
      if (dup) return { payment: dup, duplicate: true };
    }
    try {
      const payment = await this.invoices.manager.transaction(async (m) => {
        await this.issueDue(m, sub, today);
        const invRepo = m.getRepository(SubscriptionInvoice);
        const open = (await invRepo.find({ where: { schoolId }, order: { dueOn: 'ASC' }, lock: { mode: 'pessimistic_write' } })).filter(
          (i) => i.amountPaid < i.amount,
        );
        const balance = open.reduce((sum, i) => sum + (i.amount - i.amountPaid), 0);
        if (balance <= 0) throw new BadRequestException('Nothing is owed right now.');
        if (dto.amount > balance) {
          throw new BadRequestException(`The payment is more than the balance of UGX ${balance.toLocaleString('en-US')}.`);
        }
        let left = dto.amount;
        for (const inv of open) {
          if (left <= 0) break;
          const take = Math.min(left, inv.amount - inv.amountPaid);
          inv.amountPaid += take;
          left -= take;
          await invRepo.save(inv);
        }
        const payRepo = m.getRepository(SubscriptionPayment);
        const saved = await payRepo.save(
          payRepo.create({
            schoolId,
            amount: dto.amount,
            method: dto.method,
            reference: dto.reference ?? null,
            paidOn: dto.paidOn ?? today,
            note: dto.note ?? null,
            recordedBy: actor.name,
          }),
        );
        await this.audit.record(
          actor,
          { action: 'pay', table: 'subscription_payments', recordId: saved.id, newValue: { amount: dto.amount, method: dto.method, reference: saved.reference, paidOn: saved.paidOn } },
          m,
        );
        return saved;
      });
      return { payment, duplicate: false };
    } catch (e) {
      // Two requests with the same reference raced. The unique index kept one; return that one.
      if (dto.reference && isUnique(e)) {
        const dup = await this.payments.findOneOrFail({ where: { schoolId, method: dto.method, reference: dto.reference } });
        return { payment: dup, duplicate: true };
      }
      throw e;
    }
  }

  // Gives a school more time, until the given day, or clears the extension when until is null.
  async setGrace(schoolId: string, actor: Actor, until: string | null): Promise<BillingStatus> {
    await this.requireSchool(schoolId);
    const sub = await this.subs.findOne({ where: { schoolId } });
    if (!sub) throw new BadRequestException('Set this school’s subscription first.');
    if (until !== null && until < kampalaToday()) throw new BadRequestException('The extension must end today or later.');
    const before = sub.graceExtendedUntil;
    sub.graceExtendedUntil = until;
    await this.subs.save(sub);
    await this.audit.record(actor, {
      action: 'update',
      table: 'school_subscriptions',
      recordId: sub.id,
      oldValue: { graceExtendedUntil: before },
      newValue: { graceExtendedUntil: until },
    });
    return this.status(schoolId);
  }

  private async requireSchool(schoolId: string, m?: EntityManager): Promise<void> {
    const repo = m ? m.getRepository(School) : this.schools;
    if (!(await repo.findOne({ where: { id: schoolId } }))) throw new NotFoundException('School not found');
  }
}
