import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import { AuditService } from '../../common/audit/audit.service';
import { Actor } from '../../common/decorators';
import { renderPdf } from '../../common/pdf';
import { Perm, requirePermission } from '../../common/permissions';
import { todayIso } from '../../common/util';
import { MessagingService } from '../messaging/messaging.service';
import { SchoolService } from '../school/school.service';
import { LabItem, LabMovement, LabPractical } from './lab.entities';
import { CountLabDto, CreateLabItemDto, CreatePracticalDto, LabMoveDto, ReceiveLabDto, ShareRecordDto, UpdateLabItemDto, UpdatePracticalDto } from './dto';
import { pdfHeading, pdfTable } from '../library/library.pdf';

const isUnique = (e: unknown) => (e as { code?: string }).code === '23505';
const escapeLike = (s: string) => s.replace(/[\\%_]/g, '\\$&');
const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

@Injectable()
export class LabService {
  constructor(
    @InjectRepository(LabItem) private readonly items: Repository<LabItem>,
    @InjectRepository(LabPractical) private readonly practicals: Repository<LabPractical>,
    @InjectRepository(LabMovement) private readonly movements: Repository<LabMovement>,
    private readonly school: SchoolService,
    private readonly audit: AuditService,
    private readonly messaging: MessagingService,
  ) {}

  private itemView(i: LabItem) {
    return { ...i, low: i.quantity <= i.minimumLevel };
  }

  private async lockItem(m: EntityManager, schoolId: string, id: string): Promise<LabItem> {
    const item = await m.getRepository(LabItem).findOne({ where: { id, schoolId }, lock: { mode: 'pessimistic_write' } });
    if (!item) throw new NotFoundException('Item not found');
    return item;
  }

  private async findPractical(m: EntityManager, schoolId: string, id: string): Promise<LabPractical> {
    const p = await m.getRepository(LabPractical).findOne({ where: { id, schoolId }, lock: { mode: 'pessimistic_write' } });
    if (!p) throw new NotFoundException('Practical not found');
    return p;
  }

  // Changes the stock and writes the movement line in the same transaction. Callers check the stock first.
  private async applyMove(
    m: EntityManager,
    actor: Actor,
    item: LabItem,
    kind: 'receive' | 'issue' | 'return' | 'count',
    delta: number,
    note: string | null,
    practicalId: string | null,
  ): Promise<void> {
    item.quantity += delta;
    await m.getRepository(LabItem).save(item);
    const row = await m.getRepository(LabMovement).save(
      m.getRepository(LabMovement).create({
        schoolId: actor.schoolId,
        itemId: item.id,
        practicalId,
        kind,
        quantity: delta,
        balanceAfter: item.quantity,
        note,
        byName: actor.name,
        movedOn: todayIso(),
      }),
    );
    await this.audit.record(actor, { action: 'create', table: 'lab_movements', recordId: row.id, newValue: { itemId: item.id, kind, quantity: delta, balanceAfter: item.quantity, practicalId } }, m);
  }

  // Apparatus still out for one practical: issued minus returned. Issues are stored negative, so the sum is flipped.
  private async outstanding(m: EntityManager, schoolId: string, itemId: string, practicalId: string): Promise<number> {
    const moves = await m.getRepository(LabMovement).find({ where: { schoolId, itemId, practicalId, kind: In(['issue', 'return']) } });
    return -moves.reduce((sum, mv) => sum + mv.quantity, 0);
  }

  // ---- Items -----------------------------------------------------------

  async listItems(actor: Actor, q?: string, lowOnly?: boolean) {
    requirePermission(actor, Perm.lab.view);
    const qb = this.items.createQueryBuilder('i').where('i.schoolId = :schoolId', { schoolId: actor.schoolId });
    const term = q?.trim();
    if (term) qb.andWhere('i.name ILIKE :q', { q: `%${escapeLike(term)}%` });
    const rows = await qb.orderBy('i.category', 'ASC').addOrderBy('i.name', 'ASC').getMany();
    const views = rows.map((i) => this.itemView(i));
    return lowOnly ? views.filter((i) => i.low) : views;
  }

  async createItem(actor: Actor, dto: CreateLabItemDto) {
    requirePermission(actor, Perm.lab.edit);
    const opening = dto.openingQuantity ?? 0;
    try {
      return await this.items.manager.transaction(async (m) => {
        const row = await m.getRepository(LabItem).save(
          m.getRepository(LabItem).create({
            schoolId: actor.schoolId,
            name: dto.name.trim(),
            category: dto.category,
            unit: dto.unit.trim(),
            quantity: 0,
            minimumLevel: dto.minimumLevel ?? 0,
            location: dto.location?.trim() || null,
            hazard: dto.hazard?.trim() || null,
          }),
        );
        await this.audit.record(actor, { action: 'create', table: 'lab_items', recordId: row.id, newValue: { name: row.name, category: row.category, unit: row.unit } }, m);
        if (opening > 0) await this.applyMove(m, actor, row, 'receive', opening, 'Opening stock', null);
        return this.itemView(row);
      });
    } catch (e) {
      if (isUnique(e)) throw new ConflictException('An item with this name already exists');
      throw e;
    }
  }

  async updateItem(actor: Actor, id: string, dto: UpdateLabItemDto) {
    requirePermission(actor, Perm.lab.edit);
    try {
      return await this.items.manager.transaction(async (m) => {
        const row = await this.lockItem(m, actor.schoolId, id);
        const before = { name: row.name, category: row.category, unit: row.unit, minimumLevel: row.minimumLevel, location: row.location, hazard: row.hazard };
        if (dto.name != null) row.name = dto.name.trim();
        if (dto.category != null) row.category = dto.category;
        if (dto.unit != null) row.unit = dto.unit.trim();
        if (dto.minimumLevel != null) row.minimumLevel = dto.minimumLevel;
        if (dto.location != null) row.location = dto.location.trim() || null;
        if (dto.hazard != null) row.hazard = dto.hazard.trim() || null;
        const saved = await m.getRepository(LabItem).save(row);
        await this.audit.record(actor, { action: 'update', table: 'lab_items', recordId: id, oldValue: before, newValue: { name: saved.name, category: saved.category, unit: saved.unit, minimumLevel: saved.minimumLevel, location: saved.location, hazard: saved.hazard } }, m);
        return this.itemView(saved);
      });
    } catch (e) {
      if (isUnique(e)) throw new ConflictException('An item with this name already exists');
      throw e;
    }
  }

  async receive(actor: Actor, id: string, dto: ReceiveLabDto) {
    requirePermission(actor, Perm.lab.edit);
    return this.items.manager.transaction(async (m) => {
      const item = await this.lockItem(m, actor.schoolId, id);
      await this.applyMove(m, actor, item, 'receive', dto.quantity, dto.note?.trim() || 'Received', null);
      return this.itemView(item);
    });
  }

  // Sets the stock to the counted figure. The movement records the difference.
  async count(actor: Actor, id: string, dto: CountLabDto) {
    requirePermission(actor, Perm.lab.edit);
    return this.items.manager.transaction(async (m) => {
      const item = await this.lockItem(m, actor.schoolId, id);
      const delta = dto.countedQuantity - item.quantity;
      if (delta === 0) throw new BadRequestException('The count matches the stock, so nothing changed');
      await this.applyMove(m, actor, item, 'count', delta, dto.note.trim(), null);
      return this.itemView(item);
    });
  }

  // Apparatus or chemicals leave the shelf for a practical. Only a planned practical can take them.
  async issueToPractical(actor: Actor, id: string, dto: LabMoveDto) {
    requirePermission(actor, Perm.lab.edit);
    return this.items.manager.transaction(async (m) => {
      const item = await this.lockItem(m, actor.schoolId, id);
      const p = await this.findPractical(m, actor.schoolId, dto.practicalId);
      if (p.status !== 'planned') throw new ConflictException('Items can only be issued to a practical that is still planned');
      if (item.quantity < dto.quantity) throw new ConflictException(`Only ${item.quantity} ${item.unit} of ${item.name} in stock`);
      await this.applyMove(m, actor, item, 'issue', -dto.quantity, `Issued for ${p.title}`, p.id);
      return this.itemView(item);
    });
  }

  // Apparatus comes back from a practical. Cannot return more than is still out for that practical.
  async returnFromPractical(actor: Actor, id: string, dto: LabMoveDto) {
    requirePermission(actor, Perm.lab.edit);
    return this.items.manager.transaction(async (m) => {
      const item = await this.lockItem(m, actor.schoolId, id);
      const p = await this.findPractical(m, actor.schoolId, dto.practicalId);
      const out = await this.outstanding(m, actor.schoolId, item.id, p.id);
      if (dto.quantity > out) throw new ConflictException(`Only ${out} ${item.unit} of ${item.name} is still out for this practical`);
      await this.applyMove(m, actor, item, 'return', dto.quantity, `Returned from ${p.title}`, p.id);
      return this.itemView(item);
    });
  }

  async movementsFor(actor: Actor, itemId?: string) {
    requirePermission(actor, Perm.lab.view);
    const rows = await this.movements.find({
      where: itemId ? { schoolId: actor.schoolId, itemId } : { schoolId: actor.schoolId },
      order: { createdAt: 'DESC' },
      take: 300,
    });
    const names = new Map((await this.items.find({ where: { schoolId: actor.schoolId } })).map((i) => [i.id, i.name]));
    return rows.map((r) => ({ ...r, itemName: names.get(r.itemId) ?? '' }));
  }

  async exportItemsCsv(actor: Actor): Promise<string> {
    requirePermission(actor, Perm.lab.save);
    const rows = await this.items.find({ where: { schoolId: actor.schoolId }, order: { category: 'ASC', name: 'ASC' } });
    const header = ['name', 'category', 'unit', 'quantity', 'minimum_level', 'location', 'hazard'];
    const lines = rows.map((i) => [i.name, i.category, i.unit, i.quantity, i.minimumLevel, i.location ?? '', i.hazard ?? ''].map(csvCell).join(','));
    await this.audit.record(actor, { action: 'generate', table: 'lab_items', newValue: { export: 'csv', rows: rows.length } });
    return [header.join(','), ...lines].join('\n') + '\n';
  }

  async stockPdf(actor: Actor): Promise<Buffer> {
    requirePermission(actor, Perm.lab.print);
    const school = await this.school.getSchool(actor.schoolId);
    const rows = await this.listItems(actor);
    await this.audit.record(actor, { action: 'generate', table: 'lab_items', newValue: { report: 'stock', rows: rows.length } });
    return renderPdf((doc) => {
      const low = rows.filter((r) => r.low).length;
      pdfHeading(doc, school.name, 'Lab stock', `${rows.length} items · ${low} at or below the minimum level · printed ${todayIso()}`);
      pdfTable(
        doc,
        [
          { label: 'Item', width: 170 },
          { label: 'Category', width: 85 },
          { label: 'Quantity', width: 70, align: 'right' },
          { label: 'Minimum', width: 60, align: 'right' },
          { label: 'Location', width: 110 },
        ],
        rows.map((r) => [r.name, r.category, `${r.quantity} ${r.unit}`, String(r.minimumLevel), r.location ?? '—']),
      );
    });
  }

  // ---- Practicals ------------------------------------------------------

  async listPracticals(actor: Actor) {
    requirePermission(actor, Perm.lab.view);
    const rows = await this.practicals.find({ where: { schoolId: actor.schoolId }, order: { practicalOn: 'DESC' }, take: 300 });
    const names = new Map((await this.school.listClasses(actor.schoolId)).map((c) => [c.id, c.name]));
    return rows.map((p) => ({ ...p, className: names.get(p.classId) ?? '' }));
  }

  // The practical with what was issued to it, what came back and what is still out.
  async practicalDetail(actor: Actor, id: string) {
    requirePermission(actor, Perm.lab.view);
    const p = await this.practicals.findOne({ where: { id, schoolId: actor.schoolId } });
    if (!p) throw new NotFoundException('Practical not found');
    const cls = await this.school.getClass(actor.schoolId, p.classId).catch(() => null);
    return { ...p, className: cls?.name ?? '', lines: await this.issuedLines(actor.schoolId, p.id) };
  }

  private async issuedLines(schoolId: string, practicalId: string) {
    const moves = await this.movements.find({ where: { schoolId, practicalId, kind: In(['issue', 'return']) }, order: { createdAt: 'ASC' } });
    if (moves.length === 0) return [];
    const items = await this.items.find({ where: { schoolId, id: In([...new Set(moves.map((m) => m.itemId))]) } });
    const byId = new Map(items.map((i) => [i.id, i]));
    const lines = new Map<string, { itemId: string; name: string; unit: string; issued: number; returned: number }>();
    for (const mv of moves) {
      const item = byId.get(mv.itemId);
      const line = lines.get(mv.itemId) ?? { itemId: mv.itemId, name: item?.name ?? '', unit: item?.unit ?? '', issued: 0, returned: 0 };
      if (mv.kind === 'issue') line.issued += -mv.quantity;
      else line.returned += mv.quantity;
      lines.set(mv.itemId, line);
    }
    return [...lines.values()].map((l) => ({ ...l, outstanding: l.issued - l.returned }));
  }

  async createPractical(actor: Actor, dto: CreatePracticalDto) {
    requirePermission(actor, Perm.lab.edit);
    await this.school.getClass(actor.schoolId, dto.classId);
    return this.items.manager.transaction(async (m) => {
      const row = await m.getRepository(LabPractical).save(
        m.getRepository(LabPractical).create({
          schoolId: actor.schoolId,
          classId: dto.classId,
          subject: dto.subject.trim(),
          title: dto.title.trim(),
          practicalOn: dto.practicalOn,
          status: 'planned',
          notes: null,
          createdByName: actor.name,
        }),
      );
      await this.audit.record(actor, { action: 'create', table: 'lab_practicals', recordId: row.id, newValue: { title: row.title, classId: row.classId, practicalOn: row.practicalOn } }, m);
      return row;
    });
  }

  // Status moves on once: planned to done or cancelled. Title and date change only while planned.
  async updatePractical(actor: Actor, id: string, dto: UpdatePracticalDto) {
    requirePermission(actor, Perm.lab.edit);
    return this.items.manager.transaction(async (m) => {
      const p = await this.findPractical(m, actor.schoolId, id);
      const changesDetails = (dto.title != null && dto.title.trim() !== p.title) || (dto.practicalOn != null && dto.practicalOn !== p.practicalOn);
      const changesStatus = dto.status != null && dto.status !== p.status;
      if (p.status !== 'planned' && (changesStatus || changesDetails)) {
        throw new ConflictException('A practical that is done or cancelled can only get notes added');
      }
      const before = { status: p.status, title: p.title, practicalOn: p.practicalOn, notes: p.notes };
      if (dto.status != null) p.status = dto.status;
      if (dto.title != null) p.title = dto.title.trim();
      if (dto.practicalOn != null) p.practicalOn = dto.practicalOn;
      if (dto.notes != null) p.notes = dto.notes.trim() || null;
      const saved = await m.getRepository(LabPractical).save(p);
      await this.audit.record(actor, { action: 'update', table: 'lab_practicals', recordId: id, oldValue: before, newValue: { status: saved.status, title: saved.title, practicalOn: saved.practicalOn, notes: saved.notes } }, m);
      return saved;
    });
  }

  // Same meaning as the messaging share: the note goes to the chosen roles' inbox.
  async sharePractical(actor: Actor, id: string, dto: ShareRecordDto) {
    requirePermission(actor, Perm.lab.share);
    const detail = await this.practicalDetail(actor, id);
    const lines = [`${detail.title} · ${detail.className} · ${detail.practicalOn} · ${detail.status}`];
    for (const l of detail.lines) lines.push(`${l.name}: issued ${l.issued}, returned ${l.returned}, still out ${l.outstanding} ${l.unit}`);
    if (detail.lines.length === 0) lines.push('No items issued yet.');
    return this.messaging.share(actor, { page: 'lab', recordId: id, toRoles: dto.toRoles, title: dto.title, body: lines.join('\n').slice(0, 2000) });
  }
}
