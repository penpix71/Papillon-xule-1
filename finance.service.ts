import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { unlink } from 'fs/promises';
import { AuditService } from '../../common/audit/audit.service';
import { nextCounter, padNumber } from '../../common/counter';
import { Actor } from '../../common/decorators';
import { config } from '../../config';
import { Perm, requireRole, requirePermission } from '../../common/permissions';
import { todayIso, yearOf } from '../../common/util';
import { Expense } from './expense.entities';

export interface UploadedReceipt {
  path: string;
  originalname: string;
}

@Injectable()
export class FinanceService {
  constructor(
    @InjectRepository(Expense) private readonly expenses: Repository<Expense>,
    private readonly audit: AuditService,
  ) {}

  async submit(actor: Actor, dto: { description: string; category: string; amount: number }, receipt?: UploadedReceipt) {
    requirePermission(actor, Perm.expenses.edit);
    const year = yearOf(todayIso());
    return this.expenses.manager.transaction(async (m) => {
      const repo = m.getRepository(Expense);
      const seq = await nextCounter(m, actor.schoolId, `exp:${year}`);
      const row = await repo.save(
        repo.create({
          schoolId: actor.schoolId,
          expenseNo: `EXP/${year}/${padNumber(seq, 4)}`,
          description: dto.description,
          category: dto.category,
          amount: dto.amount,
          submittedByUserId: actor.userId,
          submittedByName: actor.name,
          status: 'submitted',
          receiptPath: receipt?.path ?? null,
          receiptName: receipt?.originalname ?? null,
        }),
      );
      await this.audit.record(actor, { action: 'submit', table: 'expenses', recordId: row.id, newValue: { expenseNo: row.expenseNo, amount: row.amount } }, m);
      return row;
    });
  }

  async list(actor: Actor, status?: string) {
    requirePermission(actor, Perm.expenses.view);
    return this.expenses.find({
      where: { schoolId: actor.schoolId, ...(status ? { status: status as Expense['status'] } : {}) },
      order: { createdAt: 'DESC' },
      take: 300,
    });
  }

  async mine(actor: Actor) {
    requirePermission(actor, Perm.expenses.edit);
    return this.expenses.find({ where: { schoolId: actor.schoolId, submittedByUserId: actor.userId }, order: { createdAt: 'DESC' }, take: 100 });
  }

  async resubmit(actor: Actor, id: string) {
    requirePermission(actor, Perm.expenses.edit);
    const row = await this.findExpense(actor.schoolId, id);
    if (row.submittedByUserId !== actor.userId) throw new ForbiddenException('Only the person who submitted this can resubmit it');
    if (row.status !== 'returned') throw new ConflictException('Only returned expenses can be resubmitted');
    const before = row.status;
    row.status = 'submitted';
    row.reason = null;
    await this.expenses.save(row);
    await this.audit.record(actor, { action: 'resubmit', table: 'expenses', recordId: id, oldValue: { status: before }, newValue: { status: 'submitted' } });
    return row;
  }

  // The bursar's approval. Above the threshold it waits for the head teacher.
  async bursarApprove(actor: Actor, id: string) {
    requirePermission(actor, Perm.expenses.approve);
    const row = await this.findExpense(actor.schoolId, id);
    if (row.submittedByUserId === actor.userId) throw new ForbiddenException('You cannot approve your own expense');
    if (row.status !== 'submitted') throw new ConflictException(`This expense is ${row.status}`);
    const needsHead = row.amount >= config.expenseHeadThreshold;
    row.status = needsHead ? 'bursar_approved' : 'approved';
    row.bursarApprovedByUserId = actor.userId;
    await this.expenses.save(row);
    await this.audit.record(actor, { action: 'approve', table: 'expenses', recordId: id, oldValue: { status: 'submitted' }, newValue: { status: row.status, needsHead } });
    return row;
  }

  async headApprove(actor: Actor, id: string) {
    requireRole(actor, 'head_teacher');
    const row = await this.findExpense(actor.schoolId, id);
    if (row.status !== 'bursar_approved') throw new ConflictException(`This expense is ${row.status}. Only bursar-approved expenses wait for the head.`);
    row.status = 'approved';
    row.headApprovedByUserId = actor.userId;
    await this.expenses.save(row);
    await this.audit.record(actor, { action: 'approve', table: 'expenses', recordId: id, oldValue: { status: 'bursar_approved' }, newValue: { status: 'approved', by: 'head' } });
    return row;
  }

  async markPaid(actor: Actor, id: string, reference: string) {
    requirePermission(actor, Perm.expenses.pay);
    const row = await this.findExpense(actor.schoolId, id);
    if (row.status !== 'approved') throw new ConflictException('Only approved expenses can be paid');
    row.status = 'paid';
    row.paidByUserId = actor.userId;
    row.paidReference = reference;
    row.paidAt = new Date();
    await this.expenses.save(row);
    await this.audit.record(actor, { action: 'pay', table: 'expenses', recordId: id, oldValue: { status: 'approved' }, newValue: { status: 'paid', reference } });
    return row;
  }

  async returnToSubmitter(actor: Actor, id: string, reason: string) {
    requirePermission(actor, Perm.expenses.approve);
    return this.endState(actor, id, ['submitted', 'bursar_approved'], 'returned', reason, 'return');
  }

  async reject(actor: Actor, id: string, reason: string) {
    requirePermission(actor, Perm.expenses.approve);
    return this.endState(actor, id, ['submitted', 'bursar_approved'], 'rejected', reason, 'reject');
  }

  // Only returned or rejected expenses can be deleted. The audit trail keeps the record of it.
  async remove(actor: Actor, id: string) {
    requirePermission(actor, Perm.expenses.delete);
    const row = await this.findExpense(actor.schoolId, id);
    if (!['returned', 'rejected'].includes(row.status)) throw new ConflictException('Only returned or rejected expenses can be deleted');
    await this.audit.record(actor, { action: 'delete', table: 'expenses', recordId: id, oldValue: { expenseNo: row.expenseNo, status: row.status, amount: row.amount } });
    await this.expenses.delete({ id, schoolId: actor.schoolId });
    if (row.receiptPath) await unlink(row.receiptPath).catch(() => undefined);
    return { ok: true };
  }

  async receiptPath(actor: Actor, id: string): Promise<{ path: string; name: string }> {
    requirePermission(actor, Perm.expenses.view);
    const row = await this.findExpense(actor.schoolId, id);
    if (!row.receiptPath) throw new NotFoundException('No receipt was attached');
    return { path: row.receiptPath, name: row.receiptName ?? 'receipt' };
  }

  private async endState(actor: Actor, id: string, from: Expense['status'][], to: Expense['status'], reason: string, action: 'return' | 'reject') {
    const row = await this.findExpense(actor.schoolId, id);
    if (!from.includes(row.status)) throw new ConflictException(`This expense is ${row.status}`);
    const before = row.status;
    row.status = to;
    row.reason = reason;
    await this.expenses.save(row);
    await this.audit.record(actor, { action, table: 'expenses', recordId: id, oldValue: { status: before }, newValue: { status: to, reason } });
    return row;
  }

  private async findExpense(schoolId: string, id: string): Promise<Expense> {
    const row = await this.expenses.findOne({ where: { id, schoolId } });
    if (!row) throw new NotFoundException('Expense not found');
    return row;
  }

}
