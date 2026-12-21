// The subscription rules, as plain functions. No database and no clock: the caller passes today's date.
// Dates are ISO text (YYYY-MM-DD), which compares correctly as text.

export const GRACE_DAYS = 30;
export const CYCLE_MONTHS = [1, 3, 12];

// not_billed: the school has no subscription, so nothing is restricted.
// paid: nothing is owed.
// due: something is owed and not yet overdue.
// grace: overdue, but still inside the allowance (30 days, or a longer date the owner set).
// frozen: the allowance has run out and the balance is still owed.
export type BillingState = 'not_billed' | 'paid' | 'due' | 'grace' | 'frozen';

const pad = (n: number) => String(n).padStart(2, '0');

// Uganda is UTC+3 all year, with no daylight saving. The school's day starts at Kampala midnight.
export function kampalaToday(now: Date = new Date()): string {
  return new Date(now.getTime() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function addDays(iso: string, days: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000);
}

// Adds whole months. A day that does not exist in the new month falls on its last day
// (31 January plus one month is 28 or 29 February).
export function addMonths(iso: string, months: number): string {
  const [year0, month0, day] = iso.split('-').map(Number);
  const index = year0 * 12 + (month0 - 1) + months;
  const year = Math.floor(index / 12);
  const month = index % 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return `${year}-${pad(month + 1)}-${pad(Math.min(day, lastDay))}`;
}

// The due date of one billing cycle. Cycle 0 is the first, and it falls due on the start date.
export function cycleDueOn(startsOn: string, cycleMonths: number, cycle: number): string {
  return addMonths(startsOn, cycle * cycleMonths);
}

// The first cycle that falls due after today.
export function nextDueOn(startsOn: string, cycleMonths: number, today: string): string {
  let cycle = 0;
  while (cycleDueOn(startsOn, cycleMonths, cycle) <= today) cycle += 1;
  return cycleDueOn(startsOn, cycleMonths, cycle);
}

export interface InvoiceLine {
  dueOn: string;
  amount: number;
  amountPaid: number;
}

export interface BillingPosition {
  state: BillingState;
  balance: number;
  oldestDueOn: string | null; // the oldest invoice that is not fully paid
  graceEnds: string | null; // the last day of the allowance; null when nothing is owed
  daysLeft: number | null; // days of allowance left while in grace
}

// Where the school stands today. The allowance starts the day after the oldest unpaid invoice falls due,
// and lasts GRACE_DAYS. Clearing the balance at any point returns the school to paid, at once.
export function billingPosition(input: { today: string; invoices: InvoiceLine[]; graceExtendedUntil: string | null }): BillingPosition {
  const open = input.invoices.filter((i) => i.amountPaid < i.amount).sort((a, b) => a.dueOn.localeCompare(b.dueOn));
  const balance = open.reduce((sum, i) => sum + (i.amount - i.amountPaid), 0);
  if (balance <= 0) return { state: 'paid', balance: 0, oldestDueOn: null, graceEnds: null, daysLeft: null };

  const oldestDueOn = open[0].dueOn;
  let graceEnds = addDays(oldestDueOn, GRACE_DAYS);
  if (input.graceExtendedUntil && input.graceExtendedUntil > graceEnds) graceEnds = input.graceExtendedUntil;

  if (input.today <= oldestDueOn) return { state: 'due', balance, oldestDueOn, graceEnds, daysLeft: null };
  if (input.today <= graceEnds) return { state: 'grace', balance, oldestDueOn, graceEnds, daysLeft: daysBetween(input.today, graceEnds) };
  return { state: 'frozen', balance, oldestDueOn, graceEnds, daysLeft: 0 };
}
