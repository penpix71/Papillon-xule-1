import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, In, Repository } from 'typeorm';
import { AuditService } from '../../common/audit/audit.service';
import { Actor } from '../../common/decorators';
import { Perm, requirePermission } from '../../common/permissions';
import { attendanceRate, AttendanceTally } from '../analytics/analytics.metrics';
import { BillingService } from '../billing/billing.service';
import { AttendanceRecord } from '../attendance/attendance.entities';
import { Invoice, Payment } from '../fees/fee.entities';
import { Learner } from '../learners/learner.entities';
import { ReportCard } from '../results/results.entities';
import { Term } from '../school/school.entities';
import { SchoolService } from '../school/school.service';
import { RoleAssignment, User } from '../users/user.entities';
import { LinkParentDto } from './portal.dto';
import { ParentLink } from './portal.entities';

const isUnique = (e: unknown) => (e as { code?: string }).code === '23505';
const ALREADY_LINKED = 'This parent is already linked to this learner.';

// While the school is frozen, balances are held back, as they are for staff in the fees module.
function holdBalance(i: Invoice, frozen: boolean) {
  return frozen
    ? { amountPaid: null, balance: null, status: 'held', balanceHeld: true }
    : { amountPaid: i.amountPaid, balance: i.amountDue - i.amountPaid, status: i.status, balanceHeld: false };
}

@Injectable()
export class PortalService {
  constructor(
    @InjectRepository(ParentLink) private readonly links: Repository<ParentLink>,
    @InjectRepository(Learner) private readonly learners: Repository<Learner>,
    @InjectRepository(AttendanceRecord) private readonly attendance: Repository<AttendanceRecord>,
    @InjectRepository(ReportCard) private readonly cards: Repository<ReportCard>,
    @InjectRepository(Invoice) private readonly invoices: Repository<Invoice>,
    @InjectRepository(Payment) private readonly payments: Repository<Payment>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(RoleAssignment) private readonly roles: Repository<RoleAssignment>,
    private readonly school: SchoolService,
    private readonly billing: BillingService,
    private readonly audit: AuditService,
  ) {}

  // The learners linked to the signed-in account. A parent sees these and nothing else.
  async myLearners(actor: Actor) {
    requirePermission(actor, Perm.portal.view);
    const links = await this.links.find({ where: { schoolId: actor.schoolId, userId: actor.userId } });
    if (links.length === 0) return [];
    const pupils = await this.learners.find({
      where: { schoolId: actor.schoolId, id: In(links.map((l) => l.learnerId)) },
      order: { lastName: 'ASC', firstName: 'ASC' },
    });
    const classNames = await this.classNames(actor.schoolId);
    await this.audit.record(actor, { action: 'read', table: 'learners', recordId: null, newValue: { portal: 'linked-learners', count: pupils.length } });
    return pupils.map((p) => this.childView(p, classNames));
  }

  // One linked learner: register, approved results, fees. Anything not linked to this account is a 404.
  async learner(actor: Actor, learnerId: string, termId?: string) {
    requirePermission(actor, Perm.portal.view);
    const sid = actor.schoolId;
    const link = await this.links.findOne({ where: { schoolId: sid, userId: actor.userId, learnerId } });
    if (!link) throw new NotFoundException('Learner not found');
    const pupil = await this.findPupil(sid, learnerId);

    const terms = await this.school.listTerms(sid);
    const termName = new Map(terms.map((t) => [t.id, t.name]));
    const termStart = new Map(terms.map((t) => [t.id, t.startsOn]));
    let term: Term | undefined;
    if (termId) {
      term = terms.find((t) => t.id === termId);
      if (!term) throw new BadRequestException('Term not found for this school');
    } else {
      term = terms.find((t) => t.isCurrent);
    }

    const frozen = await this.billing.isFrozen(sid);
    const classNames = await this.classNames(sid);
    const attendance = term ? await this.attendanceFor(sid, learnerId, term) : null;

    // Approved cards only. A draft is never shown to a parent.
    const cards = await this.cards.find({ where: { schoolId: sid, learnerId, status: 'approved' } });
    cards.sort((a, b) => (termStart.get(a.termId) ?? '').localeCompare(termStart.get(b.termId) ?? ''));
    const results = cards.map((c) =>
      frozen
        ? { termName: termName.get(c.termId) ?? '', resultsHeld: true }
        : {
            termName: termName.get(c.termId) ?? '',
            overallPercent: c.overallPercent,
            overallGrade: c.overallGrade,
            position: c.position,
            outOf: c.outOf,
            lines: c.lines.map((l) => ({ name: l.name, code: l.code, percent: l.percent, grade: l.grade })),
            classTeacherRemark: c.classTeacherRemark,
            headRemark: c.headRemark,
          },
    );

    const invoices = await this.invoices.find({ where: { schoolId: sid, learnerId }, order: { invoiceNo: 'ASC' } });
    const invoiceNo = new Map(invoices.map((i) => [i.id, i.invoiceNo]));
    const payments = await this.payments.find({ where: { schoolId: sid, learnerId }, order: { createdAt: 'DESC' }, take: 100 });

    // A parent's child's details are personal, so each look is logged.
    await this.audit.record(actor, { action: 'read', table: 'learners', recordId: learnerId, newValue: { portal: 'learner' } });

    return {
      learner: this.childView(pupil, classNames),
      frozen,
      term: term ? { id: term.id, name: term.name } : null,
      attendance,
      results,
      invoices: invoices.map((i) => ({
        invoiceNo: i.invoiceNo,
        termName: termName.get(i.termId) ?? '',
        items: i.items,
        amountDue: i.amountDue,
        dueOn: i.dueOn,
        ...holdBalance(i, frozen),
      })),
      payments: payments.map((p) => ({
        receiptNo: p.receiptNo,
        invoiceNo: invoiceNo.get(p.invoiceId) ?? '',
        amount: p.amount,
        method: p.method,
        reference: p.reference,
        paidOn: p.createdAt,
      })),
    };
  }

  // Staff with learners.view see which parent accounts are linked to a learner.
  async linksFor(actor: Actor, learnerId: string) {
    requirePermission(actor, Perm.learners.view);
    await this.findPupil(actor.schoolId, learnerId);
    const rows = await this.links.find({ where: { schoolId: actor.schoolId, learnerId }, order: { createdAt: 'ASC' } });
    if (rows.length === 0) return [];
    const accounts = await this.users.find({ where: { schoolId: actor.schoolId, id: In(rows.map((r) => r.userId)) } });
    const byId = new Map(accounts.map((u) => [u.id, u]));
    return rows.map((r) => {
      const u = byId.get(r.userId);
      return { id: r.id, userId: r.userId, learnerId: r.learnerId, fullName: u?.fullName ?? '', email: u?.email ?? '', linkedByName: r.linkedByName, linkedOn: r.createdAt };
    });
  }

  // Links a parent account to a learner. Changing who can see a child's record is a learners.edit action.
  async link(actor: Actor, dto: LinkParentDto) {
    requirePermission(actor, Perm.learners.edit);
    const sid = actor.schoolId;
    await this.findPupil(sid, dto.learnerId);
    const account = await this.users.findOne({ where: { id: dto.userId, schoolId: sid } });
    if (!account) throw new NotFoundException('Account not found');
    const isParent = await this.roles.findOne({ where: { schoolId: sid, userId: dto.userId, roleCode: 'parent' } });
    if (!isParent) throw new BadRequestException('This account does not have the Parent role. Give it the Parent role first.');
    if (account.status !== 'active') throw new BadRequestException('This account is not active.');
    const existing = await this.links.findOne({ where: { schoolId: sid, userId: dto.userId, learnerId: dto.learnerId } });
    if (existing) throw new ConflictException(ALREADY_LINKED);

    try {
      const saved = await this.links.manager.transaction(async (m) => {
        const repo = m.getRepository(ParentLink);
        const row = await repo.save(
          repo.create({
            schoolId: sid,
            userId: dto.userId,
            learnerId: dto.learnerId,
            linkedByUserId: actor.userId,
            linkedByName: actor.name,
          }),
        );
        await this.audit.record(actor, { action: 'create', table: 'parent_links', recordId: row.id, newValue: { learnerId: dto.learnerId, userId: dto.userId } }, m);
        return row;
      });
      return { id: saved.id, userId: saved.userId, learnerId: saved.learnerId, fullName: account.fullName };
    } catch (e) {
      // Two requests raced on the same pair. The unique index kept one.
      if (isUnique(e)) throw new ConflictException(ALREADY_LINKED);
      throw e;
    }
  }

  async unlink(actor: Actor, id: string) {
    requirePermission(actor, Perm.learners.edit);
    const sid = actor.schoolId;
    const row = await this.links.findOne({ where: { id, schoolId: sid } });
    if (!row) throw new NotFoundException('Link not found');
    await this.links.manager.transaction(async (m) => {
      await m.getRepository(ParentLink).delete({ id, schoolId: sid });
      await this.audit.record(actor, { action: 'delete', table: 'parent_links', recordId: id, oldValue: { learnerId: row.learnerId, userId: row.userId } }, m);
    });
    return { removed: true };
  }

  private async findPupil(schoolId: string, learnerId: string): Promise<Learner> {
    const pupil = await this.learners.findOne({ where: { id: learnerId, schoolId } });
    if (!pupil) throw new NotFoundException('Learner not found');
    return pupil;
  }

  private async classNames(schoolId: string): Promise<Map<string, string>> {
    return new Map((await this.school.listClasses(schoolId)).map((c) => [c.id, c.name]));
  }

  // Only what a parent needs. Date of birth, medical data, guardians and staff names are left out.
  private childView(l: Learner, classNames: Map<string, string>) {
    return {
      id: l.id,
      admissionNo: l.admissionNo,
      firstName: l.firstName,
      lastName: l.lastName,
      otherNames: l.otherNames,
      gender: l.gender,
      className: l.classId ? classNames.get(l.classId) ?? null : null,
      boarding: l.boarding,
      status: l.status,
    };
  }

  private async attendanceFor(schoolId: string, learnerId: string, term: Term) {
    const days = await this.attendance.find({
      where: { schoolId, learnerId, onDate: Between(term.startsOn, term.endsOn) },
      order: { onDate: 'ASC' },
    });
    const t: AttendanceTally = { present: 0, late: 0, absent: 0, excused: 0 };
    for (const d of days) t[d.status as keyof AttendanceTally] += 1;
    return {
      termName: term.name,
      rate: attendanceRate(t),
      ...t,
      days: days.map((d) => ({ onDate: d.onDate, status: d.status })),
    };
  }
}
