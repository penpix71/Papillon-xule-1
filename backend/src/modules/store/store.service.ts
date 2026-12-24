import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import { AuditService } from '../../common/audit/audit.service';
import { Actor } from '../../common/decorators';
import { nextCounter, padNumber } from '../../common/counter';
import { renderPdf } from '../../common/pdf';
import { Perm, requirePermission } from '../../common/permissions';
import { todayIso, yearOf } from '../../common/util';
import { pdfHeading, pdfTable } from '../library/library.pdf';
import { MessagingService } from '../messaging/messaging.service';
import { SchoolService } from '../school/school.service';
import { RequisitionLine, StoreItem, StoreMovement, StoreRequisition } from './store.entities';
import {
  AdjustStoreDto,
  ApproveRequisitionDto,
  CreateRequisitionDto,
  CreateStoreItemDto,
  REQUISITION_STATUSES,
  ReceiveStoreDto,
  RejectRequisitionDto,
  ShareRecordDto,
  UpdateStoreItemDto,
} from './dto';

const isUnique = (e: unknown) => (e as { code?: string }).code === '23505';
const escapeLike = (s: string) => s.replace(/[\\%_]/g, '\\$&');
const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
// Whole shillings, with thousands separators.
const money = (n: number) => `UGX ${Math.round(n).toLocaleString('en-US')}`;

@Injectable()
export class StoreService {
  constructor(
    @InjectRepository(StoreItem) private readonly items: Repository<StoreItem>,
    @InjectRepository(StoreRequisition) private readonly requisitions: Repository<StoreRequisition>,
    @InjectRepository(StoreMovement) private readonly movements: Repository<StoreMovement>,
    private readonly school: SchoolService,
    private readonly audit: AuditService,
    private readonly messaging: MessagingService,
  ) {}

  private itemView(i: StoreItem) {
    return { ...i, value: i.quantity * i.unitCost, low: i.quantity <= i.reorderLevel };
  }

  private async lockItem(m: EntityManager, schoolId: string, id: string): Promise<StoreItem> {
    const item = await m.getRepository(StoreItem).findOne({ where: { id, schoolId }, lock: { mode: 'pessimistic_write' } });
    if (!item) throw new NotFoundException('Item not found');
    return item;
  }

  // Changes the stock and writes the movement line in the same transaction. Callers check stock and write their own audit row.
  private async applyMovement(
    m: EntityManager,
    actor: Actor,
    item: StoreItem,
    kind: 'receive' | 'issue' | 'adjust',
    delta: number,
    unitCost: number | null,
    reference: string | null,
    note: string | null,
    requisitionId: string | null,
    movedOn: string,
  ): Promise<StoreMovement> {
    item.quantity += delta;
    await m.getRepository(StoreItem).save(item);
    return m.getRepository(StoreMovement).save(
      m.getRepository(StoreMovement).create({
        schoolId: actor.schoolId,
        itemId: item.id,
        requisitionId,
        kind,
        quantity: delta,
        unitCost,
        balanceAfter: item.quantity,
        reference,
        note,
        byName: actor.name,
        movedOn,
      }),
    );
  }

  // ---- Items -----------------------------------------------------------

  async listItems(actor: Actor, q?: string, lowOnly?: boolean) {
    requirePermission(actor, Perm.store.view);
    const qb = this.items.createQueryBuilder('i').where('i.schoolId = :schoolId', { schoolId: actor.schoolId });
    const term = q?.trim();
    if (term) qb.andWhere('i.name ILIKE :q', { q: `%${escapeLike(term)}%` });
    const rows = await qb.orderBy('i.category', 'ASC').addOrderBy('i.name', 'ASC').getMany();
    const views = rows.map((i) => this.itemView(i));
    return lowOnly ? views.filter((i) => i.low) : views;
  }

  async createItem(actor: Actor, dto: CreateStoreItemDto) {
    requirePermission(actor, Perm.store.edit);
    try {
      return await this.items.manager.transaction(async (m) => {
        const row = await m.getRepository(StoreItem).save(
          m.getRepository(StoreItem).create({
            schoolId: actor.schoolId,
            name: dto.name.trim(),
            category: dto.category?.trim() || null,
            unit: dto.unit.trim(),
            quantity: 0,
            reorderLevel: dto.reorderLevel ?? 0,
            unitCost: 0,
          }),
        );
        await this.audit.record(actor, { action: 'create', table: 'store_items', recordId: row.id, newValue: { name: row.name, unit: row.unit, reorderLevel: row.reorderLevel } }, m);
        return this.itemView(row);
      });
    } catch (e) {
      if (isUnique(e)) throw new ConflictException('An item with this name already exists');
      throw e;
    }
  }

  async updateItem(actor: Actor, id: string, dto: UpdateStoreItemDto) {
    requirePermission(actor, Perm.store.edit);
    try {
      return await this.items.manager.transaction(async (m) => {
        const row = await this.lockItem(m, actor.schoolId, id);
        const before = { name: row.name, category: row.category, unit: row.unit, reorderLevel: row.reorderLevel };
        if (dto.name != null) row.name = dto.name.trim();
        if (dto.category != null) row.category = dto.category.trim() || null;
        if (dto.unit != null) row.unit = dto.unit.trim();
        if (dto.reorderLevel != null) row.reorderLevel = dto.reorderLevel;
        const saved = await m.getRepository(StoreItem).save(row);
        await this.audit.record(actor, { action: 'update', table: 'store_items', recordId: id, oldValue: before, newValue: { name: saved.name, category: saved.category, unit: saved.unit, reorderLevel: saved.reorderLevel } }, m);
        return this.itemView(saved);
      });
    } catch (e) {
      if (isUnique(e)) throw new ConflictException('An item with this name already exists');
      throw e;
    }
  }

  // Goods in. The unit cost becomes the weighted average of the stock held and the stock received.
  async receive(actor: Actor, id: string, dto: ReceiveStoreDto) {
    requirePermission(actor, Perm.store.edit);
    return this.items.manager.transaction(async (m) => {
      const item = await this.lockItem(m, actor.schoolId, id);
      const q = dto.quantity;
      // Average cost in whole shillings. Math.round rounds halves up. Quantity is at least 1 here, so there is no division by zero.
      const avgCost = Math.round((item.quantity * item.unitCost + q * dto.unitCost) / (item.quantity + q));
      const oldCost = item.unitCost;
      item.unitCost = avgCost;
      const reference = [dto.supplier.trim(), dto.deliveryNote?.trim() ? `DN ${dto.deliveryNote.trim()}` : null].filter(Boolean).join(' · ');
      const row = await this.applyMovement(m, actor, item, 'receive', q, dto.unitCost, reference, null, null, dto.receivedOn ?? todayIso());
      await this.audit.record(actor, { action: 'create', table: 'store_movements', recordId: row.id, newValue: { itemId: id, kind: 'receive', quantity: q, unitCost: dto.unitCost, avgCostBefore: oldCost, avgCostAfter: avgCost, reference } }, m);
      return this.itemView(item);
    });
  }

  // Stock count correction. Needs approval, because it changes stock without a document behind it.
  async adjust(actor: Actor, id: string, dto: AdjustStoreDto) {
    requirePermission(actor, Perm.store.approve);
    return this.items.manager.transaction(async (m) => {
      const item = await this.lockItem(m, actor.schoolId, id);
      const delta = dto.newQuantity - item.quantity;
      if (delta === 0) throw new BadRequestException('The count matches the stock, so nothing changed');
      const before = item.quantity;
      const row = await this.applyMovement(m, actor, item, 'adjust', delta, null, null, dto.reason.trim(), null, todayIso());
      await this.audit.record(actor, { action: 'approve', table: 'store_items', recordId: id, oldValue: { quantity: before }, newValue: { quantity: item.quantity, reason: dto.reason.trim(), movementId: row.id } }, m);
      return this.itemView(item);
    });
  }

  async movementsFor(actor: Actor, itemId?: string) {
    requirePermission(actor, Perm.store.view);
    const rows = await this.movements.find({
      where: itemId ? { schoolId: actor.schoolId, itemId } : { schoolId: actor.schoolId },
      order: { createdAt: 'DESC' },
      take: 300,
    });
    const names = new Map((await this.items.find({ where: { schoolId: actor.schoolId } })).map((i) => [i.id, i.name]));
    return rows.map((r) => ({ ...r, itemName: names.get(r.itemId) ?? '' }));
  }

  async exportItemsCsv(actor: Actor): Promise<string> {
    requirePermission(actor, Perm.store.save);
    const rows = await this.items.find({ where: { schoolId: actor.schoolId }, order: { name: 'ASC' } });
    const header = ['name', 'category', 'unit', 'quantity', 'unit_cost', 'stock_value', 'reorder_level'];
    const lines = rows.map((i) => [i.name, i.category ?? '', i.unit, i.quantity, i.unitCost, i.quantity * i.unitCost, i.reorderLevel].map(csvCell).join(','));
    await this.audit.record(actor, { action: 'generate', table: 'store_items', newValue: { export: 'csv', rows: rows.length } });
    return [header.join(','), ...lines].join('\n') + '\n';
  }

  async stockPdf(actor: Actor): Promise<Buffer> {
    requirePermission(actor, Perm.store.print);
    const school = await this.school.getSchool(actor.schoolId);
    const rows = await this.listItems(actor);
    const total = rows.reduce((s, r) => s + r.value, 0);
    await this.audit.record(actor, { action: 'generate', table: 'store_items', newValue: { report: 'stock', rows: rows.length, value: total } });
    return renderPdf((doc) => {
      pdfHeading(doc, school.name, 'Store stock', `${rows.length} items · stock value ${money(total)} · printed ${todayIso()}`);
      pdfTable(
        doc,
        [
          { label: 'Item', width: 150 },
          { label: 'Category', width: 75 },
          { label: 'Quantity', width: 65, align: 'right' },
          { label: 'Unit cost', width: 75, align: 'right' },
          { label: 'Value', width: 80, align: 'right' },
          { label: 'Reorder at', width: 50, align: 'right' },
        ],
        rows.map((r) => [r.name, r.category ?? '—', `${r.quantity} ${r.unit}`, money(r.unitCost), money(r.value), String(r.reorderLevel)]),
      );
    });
  }

  // ---- Requisitions ----------------------------------------------------

  async createRequisition(actor: Actor, dto: CreateRequisitionDto) {
    requirePermission(actor, Perm.store.edit);
    const ids = dto.lines.map((l) => l.itemId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('Each item can appear only once on a requisition');
    return this.items.manager.transaction(async (m) => {
      const found = await m.getRepository(StoreItem).find({ where: { schoolId: actor.schoolId, id: In(ids) } });
      const byId = new Map(found.map((i) => [i.id, i]));
      const lines: RequisitionLine[] = dto.lines.map((l) => {
        const it = byId.get(l.itemId);
        if (!it) throw new NotFoundException('One of the items was not found');
        return { itemId: it.id, name: it.name, unit: it.unit, quantity: l.quantity };
      });
      const today = todayIso();
      const year = yearOf(today);
      const seq = await nextCounter(m, actor.schoolId, `req:${year}`);
      const row = await m.getRepository(StoreRequisition).save(
        m.getRepository(StoreRequisition).create({
          schoolId: actor.schoolId,
          requisitionNo: `REQ/${year}/${padNumber(seq, 4)}`,
          department: dto.department.trim(),
          note: dto.note?.trim() || null,
          requestedByUserId: actor.userId,
          requestedByName: actor.name,
          requestedOn: today,
          status: 'pending',
          lines,
          decidedByUserId: null,
          decidedByName: null,
          decidedOn: null,
          decisionNote: null,
        }),
      );
      await this.audit.record(actor, { action: 'create', table: 'store_requisitions', recordId: row.id, newValue: { requisitionNo: row.requisitionNo, department: row.department, lines: lines.length } }, m);
      return row;
    });
  }

  async listRequisitions(actor: Actor, status: string = 'pending') {
    requirePermission(actor, Perm.store.view);
    if (!(REQUISITION_STATUSES as readonly string[]).includes(status)) throw new BadRequestException('Status must be pending, approved, rejected or all');
    return this.requisitions.find({
      where: status === 'all' ? { schoolId: actor.schoolId } : { schoolId: actor.schoolId, status },
      order: { createdAt: 'DESC' },
      take: 300,
    });
  }

  private async findRequisition(schoolId: string, id: string): Promise<StoreRequisition> {
    const row = await this.requisitions.findOne({ where: { id, schoolId } });
    if (!row) throw new NotFoundException('Requisition not found');
    return row;
  }

  async getRequisition(actor: Actor, id: string) {
    requirePermission(actor, Perm.store.view);
    return this.findRequisition(actor.schoolId, id);
  }

  // Approval is what issues the goods. The bursar or head teacher holds store.approve; nobody approves their own request.
  // Items are locked in id order, so two approvals can never wait on each other.
  async approve(actor: Actor, id: string, dto: ApproveRequisitionDto) {
    requirePermission(actor, Perm.store.approve);
    return this.items.manager.transaction(async (m) => {
      const req = await m.getRepository(StoreRequisition).findOne({ where: { id, schoolId: actor.schoolId }, lock: { mode: 'pessimistic_write' } });
      if (!req) throw new NotFoundException('Requisition not found');
      if (req.status !== 'pending') throw new ConflictException(`This requisition is already ${req.status}`);
      if (req.requestedByUserId && req.requestedByUserId === actor.userId) throw new ForbiddenException('You cannot approve a requisition you raised');

      const itemIds = [...new Set(req.lines.map((l) => l.itemId))].sort();
      const items = new Map<string, StoreItem>();
      for (const itemId of itemIds) items.set(itemId, await this.lockItem(m, actor.schoolId, itemId));
      const short = req.lines.filter((l) => (items.get(l.itemId)?.quantity ?? 0) < l.quantity);
      if (short.length) {
        throw new ConflictException(`Not enough in stock: ${short.map((l) => `${l.name} (${items.get(l.itemId)?.quantity ?? 0} of ${l.quantity} ${l.unit})`).join('; ')}`);
      }

      const today = todayIso();
      let value = 0;
      for (const l of req.lines) {
        const item = items.get(l.itemId);
        if (!item) throw new NotFoundException('Item not found');
        value += l.quantity * item.unitCost;
        await this.applyMovement(m, actor, item, 'issue', -l.quantity, item.unitCost, req.requisitionNo, `Issued to ${req.department}`, req.id, today);
      }
      req.status = 'approved';
      req.decidedByUserId = actor.userId;
      req.decidedByName = actor.name;
      req.decidedOn = today;
      req.decisionNote = dto.note?.trim() || null;
      const saved = await m.getRepository(StoreRequisition).save(req);
      await this.audit.record(actor, { action: 'approve', table: 'store_requisitions', recordId: id, oldValue: { status: 'pending' }, newValue: { status: 'approved', lines: req.lines.length, value } }, m);
      return saved;
    });
  }

  async reject(actor: Actor, id: string, dto: RejectRequisitionDto) {
    requirePermission(actor, Perm.store.approve);
    return this.items.manager.transaction(async (m) => {
      const req = await m.getRepository(StoreRequisition).findOne({ where: { id, schoolId: actor.schoolId }, lock: { mode: 'pessimistic_write' } });
      if (!req) throw new NotFoundException('Requisition not found');
      if (req.status !== 'pending') throw new ConflictException(`This requisition is already ${req.status}`);
      if (req.requestedByUserId && req.requestedByUserId === actor.userId) throw new ForbiddenException('You cannot decide a requisition you raised');
      req.status = 'rejected';
      req.decidedByUserId = actor.userId;
      req.decidedByName = actor.name;
      req.decidedOn = todayIso();
      req.decisionNote = dto.reason.trim();
      const saved = await m.getRepository(StoreRequisition).save(req);
      await this.audit.record(actor, { action: 'reject', table: 'store_requisitions', recordId: id, oldValue: { status: 'pending' }, newValue: { status: 'rejected', reason: dto.reason.trim() } }, m);
      return saved;
    });
  }

  async requisitionSlipPdf(actor: Actor, id: string): Promise<Buffer> {
    requirePermission(actor, Perm.store.print);
    const req = await this.findRequisition(actor.schoolId, id);
    const school = await this.school.getSchool(actor.schoolId);
    await this.audit.record(actor, { action: 'generate', table: 'store_requisitions', recordId: id, newValue: { report: 'slip' } });
    return renderPdf((doc) => {
      pdfHeading(doc, school.name, `Store requisition ${req.requisitionNo}`, `${req.department} · raised by ${req.requestedByName} on ${req.requestedOn} · ${req.status}`);
      pdfTable(
        doc,
        [
          { label: 'Item', width: 250 },
          { label: 'Unit', width: 100 },
          { label: 'Quantity', width: 145, align: 'right' },
        ],
        req.lines.map((l) => [l.name, l.unit, String(l.quantity)]),
      );
      if (req.decidedByName) {
        doc.font('Helvetica').fontSize(9).text(`${req.status === 'approved' ? 'Approved' : 'Decided'} by ${req.decidedByName} on ${req.decidedOn}${req.decisionNote ? ` · ${req.decisionNote}` : ''}`);
      }
    });
  }

  // Same meaning as the messaging share: the note goes to the chosen roles' inbox.
  async shareRequisition(actor: Actor, id: string, dto: ShareRecordDto) {
    requirePermission(actor, Perm.store.share);
    const req = await this.findRequisition(actor.schoolId, id);
    const lines = [`${req.requisitionNo} · ${req.department} · ${req.status}`];
    for (const l of req.lines) lines.push(`${l.name}: ${l.quantity} ${l.unit}`);
    if (req.decidedByName) lines.push(`${req.status === 'approved' ? 'Approved' : 'Decided'} by ${req.decidedByName} on ${req.decidedOn}`);
    return this.messaging.share(actor, { page: 'store', recordId: id, toRoles: dto.toRoles, title: dto.title, body: lines.join('\n').slice(0, 2000) });
  }
}
