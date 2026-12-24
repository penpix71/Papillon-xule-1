import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, Repository } from 'typeorm';
import { AuditService } from '../../common/audit/audit.service';
import { Actor } from '../../common/decorators';
import { Perm, requirePermission } from '../../common/permissions';
import { renderPdf } from '../../common/pdf';
import { todayIso } from '../../common/util';
import { SchoolService } from '../school/school.service';
import { MessagingService } from '../messaging/messaging.service';
import { FeedingMenu, FeedingServing, MEALS } from './feeding.entities';
import { DATE_RE, FeedingShareDto, MenuDto, ServingDto } from './dto';

const isUnique = (e: unknown) => (e as { code?: string }).code === '23505';
const mealOrder = (meal: string) => MEALS.indexOf(meal as (typeof MEALS)[number]);
const ugx = (n: number) => `UGX ${n.toLocaleString('en-US')}`;

@Injectable()
export class FeedingService {
  constructor(
    @InjectRepository(FeedingMenu) private readonly menus: Repository<FeedingMenu>,
    @InjectRepository(FeedingServing) private readonly servings: Repository<FeedingServing>,
    private readonly school: SchoolService,
    private readonly messaging: MessagingService,
    private readonly audit: AuditService,
  ) {}

  async listMenus(actor: Actor, from: string, to: string): Promise<FeedingMenu[]> {
    this.range(from, to);
    const rows = await this.menus.find({ where: { schoolId: actor.schoolId, onDate: Between(from, to) } });
    return rows.sort((a, b) => a.onDate.localeCompare(b.onDate) || mealOrder(a.meal) - mealOrder(b.meal));
  }

  // One menu per day and meal. Saving again for the same day and meal updates it.
  async upsertMenu(actor: Actor, dto: MenuDto): Promise<FeedingMenu> {
    try {
      return await this.menus.manager.transaction(async (m) => {
        const repo = m.getRepository(FeedingMenu);
        let row = await repo.findOne({ where: { schoolId: actor.schoolId, onDate: dto.onDate, meal: dto.meal }, lock: { mode: 'pessimistic_write' } });
        const before = row ? { description: row.description, costPerPlate: row.costPerPlate } : null;
        if (!row) row = repo.create({ schoolId: actor.schoolId, onDate: dto.onDate, meal: dto.meal });
        row.description = dto.description.trim();
        row.costPerPlate = dto.costPerPlate ?? null;
        row.recordedByUserId = actor.userId;
        row.recordedByName = actor.name;
        const saved = await repo.save(row);
        await this.audit.record(
          actor,
          { action: before ? 'update' : 'create', table: 'feeding_menus', recordId: saved.id, oldValue: before, newValue: { onDate: dto.onDate, meal: dto.meal, costPerPlate: saved.costPerPlate } },
          m,
        );
        return saved;
      });
    } catch (e) {
      if (isUnique(e)) throw new ConflictException('This meal was saved at the same moment. Refresh and try again.');
      throw e;
    }
  }

  async listServings(actor: Actor, from: string, to: string) {
    this.range(from, to);
    const [rows, menus] = await Promise.all([
      this.servings.find({ where: { schoolId: actor.schoolId, onDate: Between(from, to) } }),
      this.menus.find({ where: { schoolId: actor.schoolId, onDate: Between(from, to) } }),
    ]);
    return rows
      .sort((a, b) => a.onDate.localeCompare(b.onDate) || mealOrder(a.meal) - mealOrder(b.meal))
      .map((s) => {
        const menu = menus.find((m) => m.onDate === s.onDate && m.meal === s.meal);
        return { ...s, description: menu?.description ?? null, costPerPlate: menu?.costPerPlate ?? null, cost: this.costOf(s, menu) };
      });
  }

  async upsertServing(actor: Actor, dto: ServingDto): Promise<FeedingServing> {
    if (dto.onDate > todayIso()) throw new BadRequestException('Servings cannot be recorded for a future date');
    if (dto.platesServed > dto.platesPrepared) throw new BadRequestException('Plates served cannot be more than plates prepared');
    try {
      return await this.servings.manager.transaction(async (m) => {
        const repo = m.getRepository(FeedingServing);
        let row = await repo.findOne({ where: { schoolId: actor.schoolId, onDate: dto.onDate, meal: dto.meal }, lock: { mode: 'pessimistic_write' } });
        const before = row ? { platesPrepared: row.platesPrepared, platesServed: row.platesServed } : null;
        if (!row) row = repo.create({ schoolId: actor.schoolId, onDate: dto.onDate, meal: dto.meal });
        row.platesPrepared = dto.platesPrepared;
        row.platesServed = dto.platesServed;
        row.note = dto.note?.trim() ? dto.note.trim() : null;
        row.recordedByUserId = actor.userId;
        row.recordedByName = actor.name;
        const saved = await repo.save(row);
        await this.audit.record(
          actor,
          { action: before ? 'update' : 'create', table: 'feeding_servings', recordId: saved.id, oldValue: before, newValue: { onDate: dto.onDate, meal: dto.meal, platesPrepared: dto.platesPrepared, platesServed: dto.platesServed } },
          m,
        );
        return saved;
      });
    } catch (e) {
      if (isUnique(e)) throw new ConflictException('This meal was saved at the same moment. Refresh and try again.');
      throw e;
    }
  }

  // Money rule: cost = plates served × cost per plate. Both are whole numbers, so the product is a whole number and nothing is rounded.
  // The average per plate is rounded half up to the nearest whole shilling (Math.round, for non-negative values).
  async summary(actor: Actor, from: string, to: string) {
    const rows = await this.listServings(actor, from, to);
    const days = new Set(rows.map((r) => r.onDate)).size;
    const prepared = rows.reduce((n, r) => n + r.platesPrepared, 0);
    const served = rows.reduce((n, r) => n + r.platesServed, 0);
    const cost = rows.reduce((n, r) => n + r.cost, 0);
    const unpriced = rows.filter((r) => r.costPerPlate === null).length;
    return {
      from,
      to,
      days,
      platesPrepared: prepared,
      platesServed: served,
      wasted: prepared - served,
      cost,
      unpricedMeals: unpriced,
      averagePerPlate: served > 0 ? Math.round(cost / served) : 0,
    };
  }

  async exportCsv(actor: Actor, from: string, to: string): Promise<string> {
    const rows = await this.listServings(actor, from, to);
    const esc = (v: unknown) => {
      const s = v === null || v === undefined ? '' : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const header = ['date', 'meal', 'menu', 'plates_prepared', 'plates_served', 'cost_per_plate_ugx', 'cost_ugx', 'note', 'recorded_by'];
    const lines = rows.map((r) =>
      [r.onDate, r.meal, r.description, r.platesPrepared, r.platesServed, r.costPerPlate, r.cost, r.note, r.recordedByName].map(esc).join(','),
    );
    await this.audit.record(actor, { action: 'generate', table: 'feeding_servings', recordId: null, newValue: { save: 'csv', from, to, rows: rows.length } });
    return [header.join(','), ...lines].join('\n');
  }

  async reportPdf(actor: Actor, from: string, to: string): Promise<Buffer> {
    const [rows, s] = await Promise.all([this.listServings(actor, from, to), this.summary(actor, from, to)]);
    const { name } = await this.school.getSchool(actor.schoolId);
    await this.audit.record(actor, { action: 'generate', table: 'feeding_servings', recordId: null, newValue: { print: 'report', from, to, rows: rows.length } });
    return renderPdf((doc) => {
      doc.fontSize(16).font('Helvetica-Bold').text(name, { align: 'center' });
      doc.fontSize(12).text(`School feeding report, ${from} to ${to}`, { align: 'center' });
      doc.moveDown();
      doc.font('Helvetica').fontSize(10);
      doc.text(`Days: ${s.days}   Plates prepared: ${s.platesPrepared}   Served: ${s.platesServed}   Wasted: ${s.wasted}`);
      doc.text(`Total cost: ${ugx(s.cost)}   Average per plate: ${ugx(s.averagePerPlate)}   Unpriced meals: ${s.unpricedMeals}`);
      doc.moveDown();
      if (rows.length === 0) doc.text('No servings recorded in this period.');
      for (const r of rows) {
        const price = r.costPerPlate === null ? 'unpriced' : ugx(r.cost);
        doc.text(`${r.onDate}  ${r.meal}  ${r.description ?? 'no menu'}  prepared ${r.platesPrepared}, served ${r.platesServed}, ${price}`);
      }
    });
  }

  // Shares the period summary through the existing share inbox.
  async shareSummary(actor: Actor, dto: FeedingShareDto) {
    requirePermission(actor, Perm.feeding.view);
    const s = await this.summary(actor, dto.from, dto.to);
    const body = `Feeding ${dto.from} to ${dto.to}: ${s.days} days, ${s.platesServed} of ${s.platesPrepared} plates served, total cost ${ugx(s.cost)}.`;
    return this.messaging.share(actor, { page: 'feeding', toRoles: dto.toRoles, title: dto.title, body });
  }

  private range(from: string, to: string): void {
    if (!DATE_RE.test(from) || !DATE_RE.test(to) || from > to) throw new BadRequestException('Give a from and to date, with from on or before to');
  }

  private costOf(s: FeedingServing, menu: FeedingMenu | undefined): number {
    return menu && menu.costPerPlate !== null ? s.platesServed * menu.costPerPlate : 0;
  }
}
