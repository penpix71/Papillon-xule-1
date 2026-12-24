import { PASS_PERCENT } from './analytics.metrics';

// The figures shared by the analytics page and the Board of Governors pack. A section is null when the
// viewer lacks the permission for its data. A held section ({ held: true }) is hidden while the school is frozen.
export interface TermRef {
  id: string;
  name: string;
  startsOn: string;
  endsOn: string;
  isClosed: boolean;
}

export interface EnrolmentView {
  activeLearners: number;
  female: number;
  male: number;
  day: number;
  boarding: number;
  byClass: { classId: string; className: string; active: number; female: number; male: number }[];
}

export interface AttendanceView {
  daysRecorded: number;
  rate: number | null;
  present: number;
  late: number;
  absent: number;
  excused: number;
  byClass: { classId: string; className: string; rate: number | null; present: number; late: number; absent: number; excused: number }[];
}

export interface AcademicsView {
  held: false;
  approvedCards: number;
  draftCards: number;
  passMark: number;
  passRate: number | null;
  averagePercent: number | null;
  byClass: { classId: string; className: string; approved: number; averagePercent: number | null; passRate: number | null }[];
  byArea: { code: string; name: string; cards: number; averagePercent: number | null }[];
}

export interface FeesView {
  held: false;
  invoices: number;
  amountDue: number;
  amountPaid: number;
  balance: number;
  collectionRate: number | null;
  unpaid: number;
  partPaid: number;
  paid: number;
  byClass: { classId: string; className: string; amountDue: number; amountPaid: number; balance: number; collectionRate: number | null }[];
}

export interface HeldView {
  held: true;
}

export interface Overview {
  school: string;
  term: TermRef;
  asOf: string;
  frozen: boolean;
  enrolment: EnrolmentView | null;
  attendance: AttendanceView | null;
  academics: AcademicsView | HeldView | null;
  fees: FeesView | HeldView | null;
}

function pct(v: number | null): string {
  return v === null ? 'n/a' : `${v}%`;
}

function shillings(v: number): string {
  return v.toLocaleString('en-US');
}

// Plain sentences for the top of the pack and the text that goes out when the pack is shared.
export function headlines(ov: Overview): string[] {
  const out: string[] = [];
  const e = ov.enrolment;
  if (e) out.push(`Enrolment: ${e.activeLearners} active learners (${e.female} female, ${e.male} male).`);
  const a = ov.attendance;
  if (a) {
    out.push(a.rate === null ? 'Attendance: no registers recorded for this term yet.' : `Attendance: ${a.rate}% over ${a.daysRecorded} recorded school days.`);
  }
  const r = ov.academics;
  if (r) {
    out.push(
      r.held
        ? 'Academic results: held while the subscription is frozen.'
        : `Academic results: ${r.approvedCards} approved report cards, pass rate ${pct(r.passRate)} at ${r.passMark}%, average ${pct(r.averagePercent)}. ${r.draftCards} still in draft.`,
    );
  }
  const f = ov.fees;
  if (f) {
    out.push(
      f.held
        ? 'Fees: held while the subscription is frozen.'
        : `Fees: UGX ${shillings(f.amountPaid)} collected of UGX ${shillings(f.amountDue)} invoiced (${pct(f.collectionRate)}). ${f.unpaid + f.partPaid} invoices still have a balance.`,
    );
  }
  return out;
}

// How the figures are worked out. Printed at the back of the Board pack.
export const BOARD_BASIS: string[] = [
  'Active learners: learners whose status is active on the day the pack is made.',
  'Attendance rate: present and late days as a share of present, late and absent days. Excused days are left out.',
  `Pass rate: the share of approved report cards with an overall mark of ${PASS_PERCENT}% or more. Draft cards are not counted.`,
  'Fee collection: the amount paid as a share of the amount invoiced for the term.',
  'Results and fee figures are held back while the school subscription is frozen.',
];

export type CsvCell = string | number | null;

// One row per figure: section, scope (school or class), metric, value. Easy to open in a spreadsheet.
export function csvRows(ov: Overview): CsvCell[][] {
  const rows: CsvCell[][] = [['section', 'scope', 'metric', 'value']];
  const add = (section: string, scope: string, metric: string, value: CsvCell) => rows.push([section, scope, metric, value]);
  add('meta', ov.school, 'term', ov.term.name);
  add('meta', ov.school, 'as at', ov.asOf);

  const e = ov.enrolment;
  if (e) {
    add('enrolment', 'school', 'active learners', e.activeLearners);
    add('enrolment', 'school', 'female', e.female);
    add('enrolment', 'school', 'male', e.male);
    add('enrolment', 'school', 'day', e.day);
    add('enrolment', 'school', 'boarding', e.boarding);
    for (const c of e.byClass) {
      add('enrolment', c.className, 'active learners', c.active);
      add('enrolment', c.className, 'female', c.female);
      add('enrolment', c.className, 'male', c.male);
    }
  }

  const a = ov.attendance;
  if (a) {
    add('attendance', 'school', 'days recorded', a.daysRecorded);
    add('attendance', 'school', 'rate %', a.rate);
    for (const c of a.byClass) {
      add('attendance', c.className, 'rate %', c.rate);
      add('attendance', c.className, 'present', c.present);
      add('attendance', c.className, 'late', c.late);
      add('attendance', c.className, 'absent', c.absent);
      add('attendance', c.className, 'excused', c.excused);
    }
  }

  const r = ov.academics;
  if (r) {
    if (r.held) {
      add('academics', 'school', 'status', 'held');
    } else {
      add('academics', 'school', 'approved cards', r.approvedCards);
      add('academics', 'school', 'draft cards', r.draftCards);
      add('academics', 'school', 'pass rate %', r.passRate);
      add('academics', 'school', 'average %', r.averagePercent);
      for (const c of r.byClass) {
        add('academics', c.className, 'approved cards', c.approved);
        add('academics', c.className, 'average %', c.averagePercent);
        add('academics', c.className, 'pass rate %', c.passRate);
      }
      for (const area of r.byArea) add('academics', `${area.code} ${area.name}`.trim(), 'average %', area.averagePercent);
    }
  }

  const f = ov.fees;
  if (f) {
    if (f.held) {
      add('fees', 'school', 'status', 'held');
    } else {
      add('fees', 'school', 'amount invoiced UGX', f.amountDue);
      add('fees', 'school', 'amount paid UGX', f.amountPaid);
      add('fees', 'school', 'balance UGX', f.balance);
      add('fees', 'school', 'collection %', f.collectionRate);
      for (const c of f.byClass) {
        add('fees', c.className, 'amount invoiced UGX', c.amountDue);
        add('fees', c.className, 'amount paid UGX', c.amountPaid);
        add('fees', c.className, 'balance UGX', c.balance);
        add('fees', c.className, 'collection %', c.collectionRate);
      }
    }
  }
  return rows;
}

function csvCell(v: CsvCell): string {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: CsvCell[][]): string {
  return rows.map((r) => r.map(csvCell).join(',')).join('\n');
}
