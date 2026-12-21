import { BadRequestException } from '@nestjs/common';

// Ugandan mobile numbers to +256 format. Accepts 07xx, 256xxx or +256xxx.
export function normalizeUgandaPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/[\s\-()]/g, '');
  if (/^\+256\d{9}$/.test(digits)) return digits;
  if (/^256\d{9}$/.test(digits)) return `+${digits}`;
  if (/^0\d{9}$/.test(digits)) return `+256${digits.slice(1)}`;
  throw new BadRequestException(`Phone number not recognised: ${raw}`);
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function yearOf(iso: string): number {
  return Number(iso.slice(0, 4));
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export interface GradeBand {
  min: number;
  grade: string;
  label: string;
}

// Default UCE-style bands for secondary levels. Schools can change them in school settings.
export const DEFAULT_GRADE_BANDS: GradeBand[] = [
  { min: 80, grade: 'D1', label: 'Distinction' },
  { min: 75, grade: 'D2', label: 'Distinction' },
  { min: 70, grade: 'C3', label: 'Credit' },
  { min: 65, grade: 'C4', label: 'Credit' },
  { min: 60, grade: 'C5', label: 'Credit' },
  { min: 55, grade: 'C6', label: 'Credit' },
  { min: 50, grade: 'P7', label: 'Pass' },
  { min: 45, grade: 'P8', label: 'Pass' },
  { min: 0, grade: 'F9', label: 'Fail' },
];

export function gradeFor(percent: number, bands: GradeBand[]): string {
  const sorted = [...bands].sort((a, b) => b.min - a.min);
  const hit = sorted.find((b) => percent >= b.min);
  return hit ? hit.grade : 'F9';
}

export function paginate(page?: number, pageSize?: number): { skip: number; take: number; page: number; pageSize: number } {
  const size = Math.min(Math.max(pageSize ?? 25, 1), 200);
  const p = Math.max(page ?? 1, 1);
  return { skip: (p - 1) * size, take: size, page: p, pageSize: size };
}
