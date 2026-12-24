import { BadRequestException } from '@nestjs/common';

const DAY_MS = 86_400_000;

// Reads a YYYY-MM-DD date and refuses one that does not exist (for example 30 February).
export function parseIsoDate(value: string, label: string): Date {
  const d = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) {
    throw new BadRequestException(`${label} is not a real date`);
  }
  return d;
}

// Leave days: calendar days from start to end, counting both ends (1 June to 1 June is 1 day).
// Weekends and public holidays are counted too. The school can change this rule when it is decided.
export function inclusiveDays(startDate: string, endDate: string): number {
  const start = parseIsoDate(startDate, 'Start date').getTime();
  const end = parseIsoDate(endDate, 'End date').getTime();
  if (end < start) throw new BadRequestException('End date is before the start date');
  return Math.round((end - start) / DAY_MS) + 1;
}
