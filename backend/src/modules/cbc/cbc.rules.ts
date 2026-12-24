import { ScaleLabel } from './cbc.entities';

// CBC runs from Nursery to P7. Secondary classes are not rated on this page.
export const CBC_LEVELS = ['Nursery', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7'] as const;

export function isCbcLevel(level: string): boolean {
  return (CBC_LEVELS as readonly string[]).includes(level);
}

// VERIFY before live use. These competency labels and codes are placeholders. Check them against the
// school's approved report card, and change them under CBC settings, before any report is printed for parents.
export const DEFAULT_CBC_SCALE: ScaleLabel[] = [
  { code: 'EE', label: 'Exceeding expectations' }, // VERIFY
  { code: 'ME', label: 'Meeting expectations' }, // VERIFY
  { code: 'AE', label: 'Approaching expectations' }, // VERIFY
  { code: 'BE', label: 'Below expectations' }, // VERIFY
];

export const SCALE_MIN = 2;
export const SCALE_MAX = 6;

// Codes must be unique and short. Labels must not be blank.
export function checkScale(labels: ScaleLabel[]): string | null {
  if (labels.length < SCALE_MIN || labels.length > SCALE_MAX) return `The scale needs ${SCALE_MIN} to ${SCALE_MAX} labels`;
  const codes = labels.map((l) => l.code.trim().toUpperCase());
  if (codes.some((c) => c.length === 0 || c.length > 8)) return 'Each code needs 1 to 8 characters';
  if (new Set(codes).size !== codes.length) return 'Each code must be different';
  if (labels.some((l) => l.label.trim().length === 0)) return 'Each label needs a name';
  return null;
}

// Labels in the order given, with codes in upper case, so stored ratings match what people type.
export function normaliseScale(labels: ScaleLabel[]): ScaleLabel[] {
  return labels.map((l) => ({ code: l.code.trim().toUpperCase(), label: l.label.trim() }));
}

export function labelFor(code: string, labels: ScaleLabel[]): string {
  return labels.find((l) => l.code === code)?.label ?? code;
}
