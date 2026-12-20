import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Actor } from '../../common/decorators';
import { Perm, requirePermission } from '../../common/permissions';
import { todayIso } from '../../common/util';
import { SchoolService } from '../school/school.service';

// Each card appears only when the viewer holds the permission for the data behind it.
@Injectable()
export class DashboardService {
  constructor(private readonly ds: DataSource, private readonly school: SchoolService) {}

  async summary(actor: Actor) {
    requirePermission(actor, Perm.dashboard.view);
    const has = (p: string) => actor.permissions.includes(p);
    const sid = actor.schoolId;
    const today = todayIso();
    const term = (await this.school.listTerms(sid)).find((t) => t.isCurrent) ?? null;
    const out: Record<string, unknown> = { today, term: term ? term.name : null };

    if (has(Perm.learners.view)) {
      const [r] = await this.ds.query(`SELECT count(*)::int AS n FROM learners WHERE school_id = $1 AND status = 'active'`, [sid]);
      out.activeLearners = r.n;
    }
    if (has(Perm.attendance.view)) {
      const rows: { status: string; n: number }[] = await this.ds.query(
        `SELECT status, count(*)::int AS n FROM attendance_records WHERE school_id = $1 AND on_date = $2 GROUP BY status`,
        [sid, today],
      );
      out.attendanceToday = Object.fromEntries(['present', 'absent', 'late', 'excused'].map((s) => [s, rows.find((r) => r.status === s)?.n ?? 0]));
    }
    if (has(Perm.marks.moderate) && term) {
      const [r] = await this.ds.query(`SELECT count(*)::int AS n FROM assessments WHERE school_id = $1 AND term_id = $2 AND status = 'open'`, [sid, term.id]);
      out.marksOpenForModeration = r.n;
    }
    if (has(Perm.marks.lock) && term) {
      const [r] = await this.ds.query(`SELECT count(*)::int AS n FROM assessments WHERE school_id = $1 AND term_id = $2 AND status = 'moderated'`, [sid, term.id]);
      out.marksAwaitingLock = r.n;
    }
    if (has(Perm.admissions.view)) {
      const [r] = await this.ds.query(`SELECT count(*)::int AS n FROM applications WHERE school_id = $1 AND status IN ('documents_pending','ready')`, [sid]);
      out.admissionsOpen = r.n;
    }
    if (has(Perm.fees.view) && term) {
      const [r] = await this.ds.query(
        `SELECT COALESCE(sum(amount_due - amount_paid), 0)::int AS owed FROM invoices WHERE school_id = $1 AND term_id = $2`,
        [sid, term.id],
      );
      out.feesOutstanding = r.owed;
    }
    if (has(Perm.expenses.approve)) {
      const [r] = await this.ds.query(
        `SELECT count(*)::int AS n FROM expenses WHERE school_id = $1 AND status IN ('submitted','bursar_approved')`,
        [sid],
      );
      out.expensesAwaitingApproval = r.n;
    }
    return out;
  }
}
