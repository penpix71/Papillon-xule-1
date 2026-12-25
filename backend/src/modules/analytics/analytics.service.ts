import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditService } from '../../common/audit/audit.service';
import { Actor } from '../../common/decorators';
import { Perm, requirePermission } from '../../common/permissions';
import { todayIso } from '../../common/util';
import { BillingService } from '../billing/billing.service';
import { AttendanceRecord } from '../attendance/attendance.entities';
import { Invoice } from '../fees/fee.entities';
import { Learner } from '../learners/learner.entities';
import { MessagingService } from '../messaging/messaging.service';
import { ReportCard } from '../results/results.entities';
import { SchoolClass, Term } from '../school/school.entities';
import { SchoolService } from '../school/school.service';
import { attendanceRate, AttendanceTally, average, collectionRate, passRate, PASS_PERCENT } from './analytics.metrics';
import { ShareSummaryDto } from './analytics.dto';
import { renderOverviewPdf } from './reporting.pdf';
import { AcademicsView, AttendanceView, EnrolmentView, FeesView, headlines, Overview, csvRows, toCsv } from './reporting';

const TALLY_KEYS: readonly string[] = ['present', 'late', 'absent', 'excused'];

function emptyTally(): AttendanceTally {
  return { present: 0, late: 0, absent: 0, excused: 0 };
}

function addTally(t: AttendanceTally, status: string, n: number): void {
  if (TALLY_KEYS.includes(status)) t[status as keyof AttendanceTally] += n;
}

@Injectable()
export class AnalyticsService {
  constructor(
    @InjectRepository(Learner) private readonly learners: Repository<Learner>,
    @InjectRepository(AttendanceRecord) private readonly attendance: Repository<AttendanceRecord>,
    @InjectRepository(ReportCard) private readonly cards: Repository<ReportCard>,
    @InjectRepository(Invoice) private readonly invoices: Repository<Invoice>,
    private readonly school: SchoolService,
    private readonly billing: BillingService,
    private readonly audit: AuditService,
    private readonly messaging: MessagingService,
  ) {}

  // The on-screen figures. Only the analytics view permission is needed; each section also checks its own data.
  async overview(actor: Actor, termId?: string): Promise<Overview> {
    requirePermission(actor, Perm.analytics.view);
    const ov = await this.figures(actor, termId);
    await this.audit.record(actor, { action: 'read', table: 'analytics', recordId: ov.term.id, newValue: { view: 'overview' } });
    return ov;
  }

  // Builds the figures for one term. A section is included only when the actor holds the permission for its data,
  // so a role never gets fee or result figures it could not open elsewhere.
  async figures(actor: Actor, termId?: string): Promise<Overview> {
    const sid = actor.schoolId;
    const has = (p: string) => actor.permissions.includes(p);
    const term = await this.resolveTerm(sid, termId);
    const { name } = await this.school.getSchool(sid);
    const frozen = await this.billing.isFrozen(sid);
    const classes = await this.school.listClasses(sid);

    const pupils = has(Perm.learners.view) || has(Perm.fees.view)
      ? await this.learners.find({ where: { schoolId: sid }, select: { id: true, classId: true, gender: true, boarding: true, status: true } })
      : [];

    return {
      school: name,
      term: { id: term.id, name: term.name, startsOn: term.startsOn, endsOn: term.endsOn, isClosed: term.isClosed },
      asOf: todayIso(),
      frozen,
      enrolment: has(Perm.learners.view) ? this.enrolmentView(pupils, classes) : null,
      attendance: has(Perm.attendance.view) ? await this.attendanceView(sid, term, classes) : null,
      academics: has(Perm.reports.view) ? (frozen ? { held: true } : await this.academicsView(sid, term, classes)) : null,
      fees: has(Perm.fees.view) ? (frozen ? { held: true } : await this.feesView(sid, term, classes, pupils)) : null,
    };
  }

  // Without a term, the current term is used. A term from another school is refused.
  private async resolveTerm(schoolId: string, termId?: string): Promise<Term> {
    if (!termId) return this.school.currentTerm(schoolId);
    const term = (await this.school.listTerms(schoolId)).find((t) => t.id === termId);
    if (!term) throw new BadRequestException('Term not found for this school');
    return term;
  }

  private enrolmentView(pupils: Learner[], classes: SchoolClass[]): EnrolmentView {
    const active = pupils.filter((p) => p.status === 'active');
    const count = (list: Learner[]) => ({ female: list.filter((p) => p.gender === 'female').length, male: list.filter((p) => p.gender === 'male').length });
    return {
      activeLearners: active.length,
      ...count(active),
      day: active.filter((p) => !p.boarding).length,
      boarding: active.filter((p) => p.boarding).length,
      byClass: classes.map((c) => {
        const inClass = active.filter((p) => p.classId === c.id);
        return { classId: c.id, className: c.name, active: inClass.length, ...count(inClass) };
      }),
    };
  }

  private async attendanceView(schoolId: string, term: Term, classes: SchoolClass[]): Promise<AttendanceView> {
    const counts: { classId: string; status: string; n: number }[] = await this.attendance.query(
      `SELECT class_id AS "classId", status, COUNT(*)::int AS n
       FROM attendance_records
       WHERE school_id = $1 AND on_date BETWEEN $2 AND $3
       GROUP BY class_id, status`,
      [schoolId, term.startsOn, term.endsOn],
    );
    const dayRows: { n: number }[] = await this.attendance.query(
      `SELECT COUNT(DISTINCT on_date)::int AS n
       FROM attendance_records
       WHERE school_id = $1 AND on_date BETWEEN $2 AND $3`,
      [schoolId, term.startsOn, term.endsOn],
    );
    const total = emptyTally();
    const perClass = new Map<string, AttendanceTally>();
    for (const row of counts) {
      addTally(total, row.status, row.n);
      const t = perClass.get(row.classId) ?? emptyTally();
      addTally(t, row.status, row.n);
      perClass.set(row.classId, t);
    }
    return {
      daysRecorded: dayRows[0]?.n ?? 0,
      rate: attendanceRate(total),
      ...total,
      byClass: classes.map((c) => {
        const t = perClass.get(c.id) ?? emptyTally();
        return { classId: c.id, className: c.name, rate: attendanceRate(t), ...t };
      }),
    };
  }

  // Only approved report cards count. Drafts are reported as a number, never as results.
  private async academicsView(schoolId: string, term: Term, classes: SchoolClass[]): Promise<AcademicsView> {
    const all = await this.cards.find({ where: { schoolId, termId: term.id } });
    const approved = all.filter((c) => c.status === 'approved');
    const percents = approved.map((c) => c.overallPercent);

    const areas = new Map<string, { name: string; percents: number[] }>();
    for (const card of approved) {
      for (const line of card.lines) {
        const a = areas.get(line.code) ?? { name: line.name, percents: [] };
        a.percents.push(line.percent);
        areas.set(line.code, a);
      }
    }

    return {
      held: false,
      approvedCards: approved.length,
      draftCards: all.length - approved.length,
      passMark: PASS_PERCENT,
      passRate: passRate(percents),
      averagePercent: average(percents),
      byClass: classes.map((c) => {
        const mine = approved.filter((x) => x.classId === c.id).map((x) => x.overallPercent);
        return { classId: c.id, className: c.name, approved: mine.length, averagePercent: average(mine), passRate: passRate(mine) };
      }),
      byArea: [...areas.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([code, a]) => ({ code, name: a.name, cards: a.percents.length, averagePercent: average(a.percents) })),
    };
  }

  // Money is whole shillings, so the sums are exact. The learner's current class decides the class row.
  private async feesView(schoolId: string, term: Term, classes: SchoolClass[], pupils: Learner[]): Promise<FeesView> {
    const invoices = await this.invoices.find({ where: { schoolId, termId: term.id } });
    const classOf = new Map(pupils.map((p) => [p.id, p.classId]));
    const figures = (list: Invoice[]) => {
      const due = list.reduce((s, i) => s + i.amountDue, 0);
      const paid = list.reduce((s, i) => s + i.amountPaid, 0);
      return { amountDue: due, amountPaid: paid, balance: due - paid, collectionRate: collectionRate(due, paid) };
    };
    return {
      held: false,
      invoices: invoices.length,
      ...figures(invoices),
      unpaid: invoices.filter((i) => i.status === 'unpaid').length,
      partPaid: invoices.filter((i) => i.status === 'partial').length,
      paid: invoices.filter((i) => i.status === 'paid').length,
      byClass: classes.map((c) => ({
        classId: c.id,
        className: c.name,
        ...figures(invoices.filter((i) => classOf.get(i.learnerId) === c.id)),
      })),
    };
  }

  async pdf(actor: Actor, termId?: string): Promise<Buffer> {
    requirePermission(actor, Perm.analytics.print);
    const ov = await this.figures(actor, termId);
    const buf = await renderOverviewPdf({ title: 'Analytics', overview: ov });
    await this.audit.record(actor, { action: 'generate', table: 'analytics', recordId: ov.term.id, newValue: { print: 'overview.pdf' } });
    return buf;
  }

  async csv(actor: Actor, termId?: string): Promise<string> {
    requirePermission(actor, Perm.analytics.save);
    const ov = await this.figures(actor, termId);
    const rows = csvRows(ov);
    await this.audit.record(actor, { action: 'generate', table: 'analytics', recordId: ov.term.id, newValue: { save: 'csv', rows: rows.length - 1 } });
    return toCsv(rows);
  }

  // Share = a note to other roles through the messaging inbox. No SMS or email is sent.
  // The text holds only the headline figures the sharer can see.
  async shareSummary(actor: Actor, dto: ShareSummaryDto) {
    requirePermission(actor, Perm.analytics.share);
    const ov = await this.figures(actor, dto.termId);
    return this.messaging.share(actor, {
      page: 'analytics',
      recordId: ov.term.id,
      toRoles: dto.toRoles,
      title: dto.title,
      body: headlines(ov).join('\n').slice(0, 2000),
    });
  }
}
