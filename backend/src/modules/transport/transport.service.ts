import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { AuditService } from '../../common/audit/audit.service';
import { Actor } from '../../common/decorators';
import { Perm, requirePermission } from '../../common/permissions';
import { renderPdf } from '../../common/pdf';
import { normalizeUgandaPhone } from '../../common/util';
import { SchoolService } from '../school/school.service';
import { SchoolClass, Term } from '../school/school.entities';
import { Guardian, Learner } from '../learners/learner.entities';
import { MessagingService } from '../messaging/messaging.service';
import { TransportRider, TransportRoute, TransportStop } from './transport.entities';
import { ReleaseRiderDto, RiderDto, RouteDto, RouteMessageDto, RouteShareDto, StopDto, UpdateRouteDto, UpdateStopDto } from './dto';

const isUnique = (e: unknown) => (e as { code?: string }).code === '23505';

@Injectable()
export class TransportService {
  constructor(
    @InjectRepository(TransportRoute) private readonly routes: Repository<TransportRoute>,
    @InjectRepository(TransportStop) private readonly stops: Repository<TransportStop>,
    @InjectRepository(TransportRider) private readonly riders: Repository<TransportRider>,
    @InjectRepository(Learner) private readonly learners: Repository<Learner>,
    @InjectRepository(Guardian) private readonly guardians: Repository<Guardian>,
    @InjectRepository(Term) private readonly terms: Repository<Term>,
    private readonly school: SchoolService,
    private readonly messaging: MessagingService,
    private readonly audit: AuditService,
  ) {}

  // ---- routes and stops ----

  async listRoutes(actor: Actor, termId?: string) {
    const routes = await this.routes.find({ where: { schoolId: actor.schoolId }, order: { name: 'ASC' } });
    const stops = routes.length ? await this.stops.find({ where: { schoolId: actor.schoolId, routeId: In(routes.map((r) => r.id)) }, order: { sortOrder: 'ASC', name: 'ASC' } }) : [];
    const term = termId ? await this.termOf(actor.schoolId, termId) : await this.terms.findOne({ where: { schoolId: actor.schoolId, isCurrent: true } });
    const active = term ? await this.activeRiders(actor.schoolId, term.id) : [];
    return routes.map((r) => ({
      ...r,
      stops: stops.filter((s) => s.routeId === r.id),
      riders: active.filter((x) => x.routeId === r.id).length,
    }));
  }

  async createRoute(actor: Actor, dto: RouteDto): Promise<TransportRoute> {
    const phone = dto.driverPhone ? normalizeUgandaPhone(dto.driverPhone) : null;
    try {
      return await this.routes.manager.transaction(async (m) => {
        const repo = m.getRepository(TransportRoute);
        const row = await repo.save(
          repo.create({ schoolId: actor.schoolId, name: dto.name, vehicleReg: dto.vehicleReg, driverName: dto.driverName, driverPhone: phone, capacity: dto.capacity, active: true }),
        );
        await this.audit.record(actor, { action: 'create', table: 'transport_routes', recordId: row.id, newValue: { name: dto.name, capacity: dto.capacity } }, m);
        return row;
      });
    } catch (e) {
      if (isUnique(e)) throw new ConflictException('A route with that name already exists');
      throw e;
    }
  }

  async updateRoute(actor: Actor, id: string, dto: UpdateRouteDto): Promise<TransportRoute> {
    const row = await this.routeOf(actor.schoolId, id);
    const term = await this.terms.findOne({ where: { schoolId: actor.schoolId, isCurrent: true } });
    const nextCapacity = dto.capacity ?? row.capacity;
    if (term && nextCapacity < (await this.activeRiders(actor.schoolId, term.id)).filter((x) => x.routeId === id).length) {
      throw new ConflictException('More learners are on this route than the new capacity allows');
    }
    const before = { name: row.name, capacity: row.capacity, active: row.active };
    if (dto.driverPhone !== undefined) row.driverPhone = normalizeUgandaPhone(dto.driverPhone);
    Object.assign(row, {
      name: dto.name ?? row.name,
      vehicleReg: dto.vehicleReg ?? row.vehicleReg,
      driverName: dto.driverName ?? row.driverName,
      capacity: nextCapacity,
      active: dto.active ?? row.active,
    });
    try {
      return await this.routes.manager.transaction(async (m) => {
        const saved = await m.getRepository(TransportRoute).save(row);
        await this.audit.record(actor, { action: 'update', table: 'transport_routes', recordId: id, oldValue: before, newValue: { name: saved.name, capacity: saved.capacity, active: saved.active } }, m);
        return saved;
      });
    } catch (e) {
      if (isUnique(e)) throw new ConflictException('A route with that name already exists');
      throw e;
    }
  }

  async addStop(actor: Actor, routeId: string, dto: StopDto): Promise<TransportStop> {
    await this.routeOf(actor.schoolId, routeId);
    try {
      return await this.stops.manager.transaction(async (m) => {
        const repo = m.getRepository(TransportStop);
        const row = await repo.save(repo.create({ schoolId: actor.schoolId, routeId, name: dto.name, sortOrder: dto.sortOrder, pickupTime: dto.pickupTime ?? null }));
        await this.audit.record(actor, { action: 'create', table: 'transport_stops', recordId: row.id, newValue: { routeId, name: dto.name, sortOrder: dto.sortOrder } }, m);
        return row;
      });
    } catch (e) {
      if (isUnique(e)) throw new ConflictException('This route already has a stop with that name');
      throw e;
    }
  }

  async updateStop(actor: Actor, id: string, dto: UpdateStopDto): Promise<TransportStop> {
    const row = await this.stops.findOne({ where: { id, schoolId: actor.schoolId } });
    if (!row) throw new NotFoundException('Stop not found');
    const before = { name: row.name, sortOrder: row.sortOrder, pickupTime: row.pickupTime };
    Object.assign(row, { name: dto.name ?? row.name, sortOrder: dto.sortOrder ?? row.sortOrder, pickupTime: dto.pickupTime ?? row.pickupTime });
    try {
      return await this.stops.manager.transaction(async (m) => {
        const saved = await m.getRepository(TransportStop).save(row);
        await this.audit.record(actor, { action: 'update', table: 'transport_stops', recordId: id, oldValue: before, newValue: { name: saved.name, sortOrder: saved.sortOrder, pickupTime: saved.pickupTime } }, m);
        return saved;
      });
    } catch (e) {
      if (isUnique(e)) throw new ConflictException('This route already has a stop with that name');
      throw e;
    }
  }

  // ---- riders ----

  async listRiders(actor: Actor, opts: { routeId?: string; termId?: string; includeReleased?: boolean }) {
    const term = opts.termId ? await this.termOf(actor.schoolId, opts.termId) : await this.currentTerm(actor.schoolId);
    const where: Record<string, unknown> = { schoolId: actor.schoolId, termId: term.id };
    if (opts.routeId) where.routeId = opts.routeId;
    if (!opts.includeReleased) where.releasedOn = IsNull();
    const rows = await this.riders.find({ where: where as never, order: { fromOn: 'DESC' }, take: 1000 });
    const [learnerMap, routeMap, stopMap, classMap] = await Promise.all([
      this.learnersById(actor.schoolId, rows.map((r) => r.learnerId)),
      this.routesById(actor.schoolId),
      this.stopsById(actor.schoolId),
      this.classNames(actor.schoolId),
    ]);
    return rows.map((r) => {
      const l = learnerMap.get(r.learnerId);
      return {
        ...r,
        learnerName: l ? `${l.firstName} ${l.lastName}` : null,
        admissionNo: l?.admissionNo ?? null,
        className: l?.classId ? classMap.get(l.classId) ?? null : null,
        routeName: routeMap.get(r.routeId)?.name ?? null,
        stopName: stopMap.get(r.stopId)?.name ?? null,
      };
    });
  }

  // Assigns a learner to a route and stop for the term. Capacity is checked under a lock on the route row.
  async assignRider(actor: Actor, dto: RiderDto): Promise<TransportRider> {
    const term = await this.openTerm(actor.schoolId, dto.termId);
    const learner = await this.learnerOf(actor.schoolId, dto.learnerId);
    if (learner.status !== 'active') throw new ConflictException('Only an active learner can ride the bus');
    const route = await this.routeOf(actor.schoolId, dto.routeId);
    if (!route.active) throw new ConflictException(`${route.name} is not running. Make it active before adding riders.`);
    const stop = await this.stops.findOne({ where: { id: dto.stopId, schoolId: actor.schoolId, routeId: route.id } });
    if (!stop) throw new BadRequestException('That stop is not on this route');
    return this.riders.manager.transaction(async (m) => {
      const locked = await m.getRepository(TransportRoute).findOne({ where: { id: route.id, schoolId: actor.schoolId }, lock: { mode: 'pessimistic_write' } });
      if (!locked) throw new NotFoundException('Route not found');
      const repo = m.getRepository(TransportRider);
      const active = await repo.find({ where: { schoolId: actor.schoolId, termId: term.id, releasedOn: IsNull() } });
      if (active.some((x) => x.learnerId === learner.id)) throw new ConflictException('This learner already has an active place on a route this term. Release it first.');
      if (active.filter((x) => x.routeId === locked.id).length >= locked.capacity) throw new ConflictException(`${locked.name} is full`);
      const row = await repo.save(
        repo.create({
          schoolId: actor.schoolId,
          learnerId: learner.id,
          routeId: locked.id,
          stopId: stop.id,
          termId: term.id,
          fromOn: dto.fromOn,
          releasedOn: null,
          recordedByUserId: actor.userId,
          recordedByName: actor.name,
        }),
      );
      await this.audit.record(actor, { action: 'create', table: 'transport_riders', recordId: row.id, newValue: { learnerId: learner.id, routeId: locked.id, stopId: stop.id, termId: term.id, fromOn: dto.fromOn } }, m);
      return row;
    });
  }

  async releaseRider(actor: Actor, id: string, dto: ReleaseRiderDto): Promise<TransportRider> {
    const row = await this.riders.findOne({ where: { id, schoolId: actor.schoolId } });
    if (!row) throw new NotFoundException('Rider not found');
    await this.openTerm(actor.schoolId, row.termId);
    if (row.releasedOn) throw new ConflictException('This place is already released');
    if (dto.releasedOn < row.fromOn) throw new BadRequestException('The release date cannot be before the start date');
    row.releasedOn = dto.releasedOn;
    return this.riders.manager.transaction(async (m) => {
      const saved = await m.getRepository(TransportRider).save(row);
      await this.audit.record(actor, { action: 'update', table: 'transport_riders', recordId: id, oldValue: { releasedOn: null }, newValue: { releasedOn: dto.releasedOn } }, m);
      return saved;
    });
  }

  // ---- print, save, message, share ----

  async manifestPdf(actor: Actor, routeId: string, termId?: string): Promise<Buffer> {
    const route = await this.routeOf(actor.schoolId, routeId);
    const riders = await this.listRiders(actor, { routeId, termId });
    const stops = await this.stops.find({ where: { schoolId: actor.schoolId, routeId }, order: { sortOrder: 'ASC', name: 'ASC' } });
    const { name } = await this.school.getSchool(actor.schoolId);
    await this.audit.record(actor, { action: 'generate', table: 'transport_riders', recordId: routeId, newValue: { print: 'manifest', riders: riders.length } });
    return renderPdf((doc) => {
      doc.fontSize(16).font('Helvetica-Bold').text(name, { align: 'center' });
      doc.fontSize(12).text(`Transport manifest: ${route.name} (${route.vehicleReg})`, { align: 'center' });
      doc.fontSize(10).font('Helvetica').text(`Driver: ${route.driverName}${route.driverPhone ? ', ' + route.driverPhone : ''}   Riders: ${riders.length} of ${route.capacity}`, { align: 'center' });
      doc.moveDown();
      for (const s of stops) {
        const onStop = riders.filter((r) => r.stopId === s.id);
        doc.font('Helvetica-Bold').text(`${s.name}${s.pickupTime ? '  ' + s.pickupTime : ''}  (${onStop.length})`);
        doc.font('Helvetica');
        if (onStop.length === 0) doc.text('    No riders at this stop.');
        for (const r of onStop) doc.text(`    ${r.learnerName ?? ''} (${r.admissionNo ?? ''})  ${r.className ?? ''}`);
        doc.moveDown(0.5);
      }
    });
  }

  async ridersCsv(actor: Actor, termId?: string): Promise<string> {
    const riders = await this.listRiders(actor, { termId, includeReleased: true });
    const esc = (v: unknown) => {
      const s = v === null || v === undefined ? '' : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const header = ['route', 'stop', 'admission_no', 'learner', 'class', 'from_on', 'released_on'];
    const lines = riders.map((r) => [r.routeName, r.stopName, r.admissionNo, r.learnerName, r.className, r.fromOn, r.releasedOn].map(esc).join(','));
    await this.audit.record(actor, { action: 'generate', table: 'transport_riders', recordId: null, newValue: { save: 'csv', rows: riders.length } });
    return [header.join(','), ...lines].join('\n');
  }

  // Texts each parent with SMS consent on the route's active riders. Siblings share a phone, so each number gets one text.
  async messageRoute(actor: Actor, routeId: string, dto: RouteMessageDto): Promise<{ recipients: number }> {
    const route = await this.routeOf(actor.schoolId, routeId);
    const term = await this.currentTerm(actor.schoolId);
    const riders = (await this.activeRiders(actor.schoolId, term.id)).filter((r) => r.routeId === route.id);
    if (riders.length === 0) throw new BadRequestException('No active riders on this route');
    const guardians = await this.guardians.find({
      where: { schoolId: actor.schoolId, learnerId: In(riders.map((r) => r.learnerId)), receivesSms: true },
    });
    const sent = new Set<string>();
    for (const g of guardians) {
      if (!g.phone || sent.has(g.phone)) continue;
      sent.add(g.phone);
      await this.messaging.queue(actor.schoolId, { to: g.phone, body: dto.body, learnerId: g.learnerId, guardianId: g.id, createdByUserId: actor.userId });
    }
    await this.audit.record(actor, { action: 'send', table: 'transport_routes', recordId: route.id, newValue: { audience: 'parent', recipients: sent.size, length: dto.body.length } });
    return { recipients: sent.size };
  }

  // Shares the route's manifest summary through the existing share inbox.
  async shareRoute(actor: Actor, routeId: string, dto: RouteShareDto) {
    requirePermission(actor, Perm.transport.view);
    const route = await this.routeOf(actor.schoolId, routeId);
    const term = await this.currentTerm(actor.schoolId);
    const riders = (await this.activeRiders(actor.schoolId, term.id)).filter((r) => r.routeId === route.id);
    const stops = await this.stops.count({ where: { schoolId: actor.schoolId, routeId: route.id } });
    const body = `${route.name} (${route.vehicleReg}), driver ${route.driverName}: ${riders.length} of ${route.capacity} seats used across ${stops} stops in ${term.name}.`;
    return this.messaging.share(actor, { page: 'transport', recordId: route.id, toRoles: dto.toRoles, title: dto.title, body });
  }

  // ---- internals ----

  private async routeOf(schoolId: string, id: string): Promise<TransportRoute> {
    const row = await this.routes.findOne({ where: { id, schoolId } });
    if (!row) throw new NotFoundException('Route not found');
    return row;
  }

  private async learnerOf(schoolId: string, id: string): Promise<Learner> {
    const row = await this.learners.findOne({ where: { id, schoolId } });
    if (!row) throw new NotFoundException('Learner not found');
    return row;
  }

  private async termOf(schoolId: string, id: string): Promise<Term> {
    const row = await this.terms.findOne({ where: { id, schoolId } });
    if (!row) throw new NotFoundException('Term not found');
    return row;
  }

  private async currentTerm(schoolId: string): Promise<Term> {
    return this.school.currentTerm(schoolId);
  }

  private async openTerm(schoolId: string, termId?: string): Promise<Term> {
    const term = termId ? await this.termOf(schoolId, termId) : await this.currentTerm(schoolId);
    if (term.isClosed) throw new ConflictException(`${term.name} is closed. Ask the head teacher to open it under School setup before changing transport records.`);
    return term;
  }

  private async activeRiders(schoolId: string, termId: string): Promise<TransportRider[]> {
    return this.riders.find({ where: { schoolId, termId, releasedOn: IsNull() } });
  }

  private async learnersById(schoolId: string, ids: string[]): Promise<Map<string, Learner>> {
    if (ids.length === 0) return new Map();
    const rows = await this.learners.find({ where: { schoolId, id: In([...new Set(ids)]) } });
    return new Map(rows.map((l) => [l.id, l]));
  }

  private async routesById(schoolId: string): Promise<Map<string, TransportRoute>> {
    return new Map((await this.routes.find({ where: { schoolId } })).map((r) => [r.id, r]));
  }

  private async stopsById(schoolId: string): Promise<Map<string, TransportStop>> {
    return new Map((await this.stops.find({ where: { schoolId } })).map((s) => [s.id, s]));
  }

  private async classNames(schoolId: string): Promise<Map<string, string>> {
    const classes: SchoolClass[] = await this.school.listClasses(schoolId);
    return new Map(classes.map((c) => [c.id, c.name]));
  }
}
