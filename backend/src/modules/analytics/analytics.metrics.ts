import { round1 } from '../../common/util';

// Pass mark for an overall report-card percent. VERIFY before live use: a school's own pass rule may differ.
export const PASS_PERCENT = 50;

export interface AttendanceTally {
  present: number;
  late: number;
  absent: number;
  excused: number;
}

// Present and late count as attended. Excused days are left out of the rate, so they neither help nor hurt it.
// VERIFY before live use: confirm with the school that excused days are left out.
export function attendanceRate(t: AttendanceTally): number | null {
  const attended = t.present + t.late;
  const counted = attended + t.absent;
  if (counted === 0) return null;
  return round1((attended * 100) / counted);
}

// Money stays in whole shillings everywhere. Only the percentage is rounded, to one decimal place.
export function collectionRate(amountDue: number, amountPaid: number): number | null {
  if (amountDue <= 0) return null;
  return round1((amountPaid * 100) / amountDue);
}

// Share of the given percents that reach the pass mark.
export function passRate(percents: number[], passMark: number = PASS_PERCENT): number | null {
  if (percents.length === 0) return null;
  const passed = percents.filter((p) => p >= passMark).length;
  return round1((passed * 100) / percents.length);
}

export function average(values: number[]): number | null {
  if (values.length === 0) return null;
  return round1(values.reduce((sum, v) => sum + v, 0) / values.length);
}
