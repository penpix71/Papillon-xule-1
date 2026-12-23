// Pure rules for the term reports (MOT and EOT). No database, no Nest. Unit tested in termreports.calc.spec.ts.
// Values are exact while calculating. Rounding happens only when a value is shown.

export type ReportType = 'MOT' | 'EOT';
// mot: MOT marks open. eot: EOT marks open and MOT read only. closed: EOT closed, everything read only.
export type ReportStage = 'mot' | 'eot' | 'closed';

// The marks for one learner, one subject, one term. Each paper has its own AOI 1-3 and its own paper marks.
// The report shows the subject's AOIs merged across the two papers (see mergedAoi).
export interface RawMarks {
  aoi1_p1: number | null;
  aoi2_p1: number | null;
  aoi3_p1: number | null;
  aoi1_p2: number | null;
  aoi2_p2: number | null;
  aoi3_p2: number | null;
  mot1: number | null;
  mot2: number | null;
  eot1: number | null;
  eot2: number | null;
}

export const EMPTY_MARKS: RawMarks = {
  aoi1_p1: null,
  aoi2_p1: null,
  aoi3_p1: null,
  aoi1_p2: null,
  aoi2_p2: null,
  aoi3_p2: null,
  mot1: null,
  mot2: null,
  eot1: null,
  eot2: null,
};

export type MarkField = keyof RawMarks;
export type Paper = 1 | 2;
export const PAPERS: Paper[] = [1, 2];
export type AoiNo = 1 | 2 | 3;

// The stored field for AOI n of paper p.
const AOI_FIELDS: Record<AoiNo, Record<Paper, MarkField>> = {
  1: { 1: 'aoi1_p1', 2: 'aoi1_p2' },
  2: { 1: 'aoi2_p1', 2: 'aoi2_p2' },
  3: { 1: 'aoi3_p1', 2: 'aoi3_p2' },
};

export function aoiField(n: AoiNo, p: Paper): MarkField {
  return AOI_FIELDS[n][p];
}

const PAPER_OF: Record<MarkField, Paper> = {
  aoi1_p1: 1,
  aoi2_p1: 1,
  aoi3_p1: 1,
  aoi1_p2: 2,
  aoi2_p2: 2,
  aoi3_p2: 2,
  mot1: 1,
  mot2: 2,
  eot1: 1,
  eot2: 2,
};

// The paper a field belongs to. Every field belongs to exactly one paper.
export function paperOfField(f: MarkField): Paper {
  return PAPER_OF[f];
}

export interface GradeBand {
  min: number;
  grade: string;
  descriptor: string;
}

// The report grade key. Stored in school settings as reportGrades; this is the default.
// Thresholds are on the decimal total, so 84.5 is B and 85 is A.
export const DEFAULT_REPORT_GRADES: GradeBand[] = [
  { min: 85, grade: 'A', descriptor: 'Exceptional' },
  { min: 70, grade: 'B', descriptor: 'Outstanding' },
  { min: 60, grade: 'C', descriptor: 'Satisfactory' },
  { min: 40, grade: 'D', descriptor: 'Basic' },
  { min: 0, grade: 'E', descriptor: 'Below Basic' },
];

export const DEFAULT_MOTTO = 'Knowledge is light';

// Tolerance for float noise, so a total that is 85 in theory is not 84.99999999 in code.
const EPS = 1e-9;

export function isNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

// Half away from zero, with a small tolerance for float noise.
export function roundTo(x: number, dp: number): number {
  const f = 10 ** dp;
  return Math.round((x + Math.sign(x) * EPS) * f) / f;
}

// Fixed decimals for display. Missing values show as a dash.
export function fmt(x: number | null | undefined, dp: number): string {
  if (!isNum(x)) return '—';
  return roundTo(x, dp).toFixed(dp);
}

// Marks are shown as typed: 3 and 2.6, not 3.0.
export function markText(x: number | null | undefined): string {
  if (!isNum(x)) return '';
  return Number.isInteger(x) ? String(x) : x.toFixed(1);
}

export function gradeFor(total: number, key: GradeBand[] = DEFAULT_REPORT_GRADES): { grade: string; descriptor: string } {
  const sorted = [...key].sort((a, b) => b.min - a.min);
  const hit = sorted.find((b) => total + EPS >= b.min) ?? sorted[sorted.length - 1];
  return { grade: hit.grade, descriptor: hit.descriptor };
}

// The key as printed, e.g. 85-100 A Exceptional. The top of each band is one below the band above it.
export function gradeKeyRows(key: GradeBand[] = DEFAULT_REPORT_GRADES): { range: string; grade: string; descriptor: string }[] {
  const sorted = [...key].sort((a, b) => b.min - a.min);
  return sorted.map((b, i) => {
    const top = i === 0 ? 100 : sorted[i - 1].min - 1;
    return { range: `${b.min}-${top}`, grade: b.grade, descriptor: b.descriptor };
  });
}

export interface SubjectCalc {
  aoi1: number | null; // merged across the two papers: exact average, null until both papers are entered
  aoi2: number | null;
  aoi3: number | null;
  avg: number | null; // out of 3, from the merged AOIs
  out20: number | null;
  paper1Out80: number | null;
  paper2Out80: number | null;
  out80: number | null; // merged: MOT and EOT papers balanced equally for EOT, the two papers for MOT
  motOut80: number | null; // the MOT exam, out of 80, averaged over its two papers
  total: number | null;
  grade: string | null;
  descriptor: string | null;
}

// Balanced final grade (chosen by the head teacher's office): the 80 is the MOT exam and the EOT exam weighted equally.
// MOT report: avg of the merged AOI 1 and AOI 2, out of 80 from the two MOT papers.
// EOT report: avg of the merged AOI 1, AOI 2 and AOI 3 (out of 20), out of 80 = average of the MOT exam and the EOT exam.
// Paper out of 80 = mark / 100 * 80.
export const MOT_EXAM_SHARE = 0.5; // share of the 80 that comes from the MOT exam. 0.5 = equal weight.

// The subject's AOI n on the report: the average of the two papers' values. Exact (no rounding).
// Null until both papers have entered it, so a single paper's value never counts on its own.
export function mergedAoi(m: RawMarks, n: AoiNo): number | null {
  const a = m[AOI_FIELDS[n][1]];
  const b = m[AOI_FIELDS[n][2]];
  return isNum(a) && isNum(b) ? (a + b) / 2 : null;
}

export function computeSubject(report: ReportType, m: RawMarks, key: GradeBand[] = DEFAULT_REPORT_GRADES): SubjectCalc {
  const aoi1 = mergedAoi(m, 1);
  const aoi2 = mergedAoi(m, 2);
  const aoi3 = mergedAoi(m, 3);
  const aois = report === 'MOT' ? [aoi1, aoi2] : [aoi1, aoi2, aoi3];
  const papers = report === 'MOT' ? [m.mot1, m.mot2] : [m.eot1, m.eot2];
  const avg = aois.every(isNum) ? (aois as number[]).reduce((a, b) => a + b, 0) / aois.length : null;
  const out20 = avg !== null ? (avg / 3) * 20 : null;
  const p1 = isNum(papers[0]) ? (papers[0] / 100) * 80 : null;
  const p2 = isNum(papers[1]) ? (papers[1] / 100) * 80 : null;
  const eotOut80 = p1 !== null && p2 !== null ? (p1 + p2) / 2 : null;
  const motOut80 = isNum(m.mot1) && isNum(m.mot2) ? ((m.mot1 / 100) * 80 + (m.mot2 / 100) * 80) / 2 : null;
  let out80: number | null;
  if (report === 'MOT') out80 = motOut80;
  else out80 = motOut80 !== null && eotOut80 !== null ? motOut80 * MOT_EXAM_SHARE + eotOut80 * (1 - MOT_EXAM_SHARE) : null;
  const total = out20 !== null && out80 !== null ? out20 + out80 : null;
  const g = total !== null ? gradeFor(total, key) : null;
  return {
    aoi1,
    aoi2,
    aoi3,
    avg,
    out20,
    paper1Out80: p1,
    paper2Out80: p2,
    out80,
    motOut80,
    total,
    grade: g?.grade ?? null,
    descriptor: g?.descriptor ?? null,
  };
}

export function motField(p: Paper): MarkField {
  return p === 1 ? 'mot1' : 'mot2';
}

export function eotField(p: Paper): MarkField {
  return p === 1 ? 'eot1' : 'eot2';
}

// The fields that must be filled before a subject counts as complete for that report.
// Each paper needs its own AOIs (MOT: AOI 1-2, EOT: AOI 1-3) and its marks. EOT also needs the MOT marks,
// because they are part of the balanced final grade.
export function requiredFields(report: ReportType): MarkField[] {
  const out: MarkField[] = [];
  for (const p of PAPERS) {
    out.push(aoiField(1, p), aoiField(2, p));
    if (report === 'EOT') out.push(aoiField(3, p));
  }
  for (const p of PAPERS) out.push(motField(p));
  if (report === 'EOT') for (const p of PAPERS) out.push(eotField(p));
  return out;
}

export function missingCount(report: ReportType, m: RawMarks | null | undefined): number {
  const row = m ?? EMPTY_MARKS;
  return requiredFields(report).filter((f) => !isNum(row[f])).length;
}

// Which fields a writer may change right now. `papers` are the papers they may write (assigned, or delegated);
// `unlocked` are the papers whose MOT an approved unlock_mot has reopened. Everything is per paper.
// A paper's AOI 1-2 and MOT mark: open in the mot stage, or while that paper is unlocked.
// A paper's AOI 3 and EOT mark: open in the eot stage only.
export function editableFields(stage: ReportStage, papers: ReadonlySet<Paper>, unlocked: ReadonlySet<Paper>): MarkField[] {
  const out: MarkField[] = [];
  for (const p of PAPERS) {
    if (!papers.has(p)) continue;
    if (stage === 'mot' || unlocked.has(p)) out.push(aoiField(1, p), aoiField(2, p), motField(p));
    if (stage === 'eot') out.push(aoiField(3, p), eotField(p));
  }
  return out;
}

// Empty cells still missing for one report, per paper. Every required field belongs to one paper.
export function pendingByPaper(report: ReportType, m: RawMarks | null | undefined): { p1: number; p2: number } {
  const row = m ?? EMPTY_MARKS;
  const out = { p1: 0, p2: 0 };
  for (const f of requiredFields(report)) {
    if (isNum(row[f])) continue;
    if (paperOfField(f) === 1) out.p1++;
    else out.p2++;
  }
  return out;
}

// The display text for a merged AOI. Two decimals at most, no trailing zeros: 2.5, 2.95, 3.
// A merged value of two one-decimal marks has at most two decimals, so this is exact. "Pending" until both papers are in.
export function aoiText(x: number | null | undefined): string {
  if (!isNum(x)) return 'Pending';
  return String(roundTo(x, 2));
}

// Initials for the teachers of one paper: "J.N. / P.O." when there is more than one. Teachers are listed by full name,
// so the order does not depend on how the rows were saved. A dash when there is none.
export function paperInitials(names: (string | null | undefined)[]): string {
  const parts = names
    .filter((n): n is string => !!n)
    .sort((a, b) => a.localeCompare(b))
    .map((n) => initialsOf(n));
  return parts.length ? parts.join(' / ') : '—';
}

export function isOneDecimal(v: number): boolean {
  return Math.abs(v * 10 - Math.round(v * 10)) < EPS;
}

const FIELD_LABEL: Record<MarkField, string> = {
  aoi1_p1: 'AOI 1 for P1',
  aoi2_p1: 'AOI 2 for P1',
  aoi3_p1: 'AOI 3 for P1',
  aoi1_p2: 'AOI 1 for P2',
  aoi2_p2: 'AOI 2 for P2',
  aoi3_p2: 'AOI 3 for P2',
  mot1: 'MOT for P1',
  mot2: 'MOT for P2',
  eot1: 'EOT for P1',
  eot2: 'EOT for P2',
};

// Returns the message to show, or null when the value is allowed. null clears a mark.
export function checkMarkValue(field: MarkField, value: number | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const label = FIELD_LABEL[field];
  if (!isNum(value)) return `${label} must be a number`;
  if (field.startsWith('aoi')) {
    if (value < 0 || value > 3) return `${label} must be between 0 and 3`;
    if (!isOneDecimal(value)) return `${label} can have one decimal place at most`;
    return null;
  }
  if (value > 100) return `${label} is above 100`;
  if (value < 0) return `${label} must be between 0 and 100`;
  if (!isOneDecimal(value)) return `${label} can have one decimal place at most`;
  return null;
}

export interface LearnerInput {
  learnerId: string;
  marks: Record<string, RawMarks | undefined>; // keyed by learning area id
}

export interface SubjectInput {
  learningAreaId: string;
  name: string;
  paper1Initials: string; // the teachers of paper 1, "J.N. / P.O." style
  paper2Initials: string;
}

export interface LearnerResult {
  learnerId: string;
  complete: boolean;
  missing: number;
  rows: { learningAreaId: string; name: string; paper1Initials: string; paper2Initials: string; marks: RawMarks; calc: SubjectCalc; missing: number }[];
  sum: number | null; // sum of subject totals, exact
  totalText: string; // "904 / 1000" or "Pending"
  averageText: string; // "90.4%" or "Pending"
  position: number | null;
  positionText: string; // "15th / 40" or "Pending"
}

export interface ClassResult {
  learners: LearnerResult[];
  classComplete: boolean;
  inClass: number;
}

// Ranks by total, highest first. Equal totals share a rank (1st, 1st, 3rd).
export function rankByTotal(items: { id: string; total: number }[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const it of items) {
    const higher = items.filter((o) => o.total > it.total + EPS).length;
    out.set(it.id, higher + 1);
  }
  return out;
}

export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

export function computeClass(
  report: ReportType,
  subjects: SubjectInput[],
  learners: LearnerInput[],
  key: GradeBand[] = DEFAULT_REPORT_GRADES,
): ClassResult {
  const results: LearnerResult[] = learners.map((l) => {
    const rows = subjects.map((s) => {
      const marks = l.marks[s.learningAreaId] ?? EMPTY_MARKS;
      return {
        learningAreaId: s.learningAreaId,
        name: s.name,
        paper1Initials: s.paper1Initials,
        paper2Initials: s.paper2Initials,
        marks,
        calc: computeSubject(report, marks, key),
        missing: missingCount(report, marks),
      };
    });
    const missing = rows.reduce((a, r) => a + r.missing, 0);
    const complete = rows.length > 0 && missing === 0;
    const sum = complete ? rows.reduce((a, r) => a + (r.calc.total ?? 0), 0) : null;
    return {
      learnerId: l.learnerId,
      complete,
      missing,
      rows,
      sum,
      totalText: '',
      averageText: '',
      position: null,
      positionText: 'Pending',
    };
  });

  const inClass = learners.length;
  const classComplete = inClass > 0 && results.every((r) => r.complete);
  if (classComplete) {
    const ranks = rankByTotal(results.map((r) => ({ id: r.learnerId, total: r.sum as number })));
    for (const r of results) {
      const sum = r.sum as number;
      const n = subjects.length;
      r.totalText = `${roundTo(sum, 0)} / ${n * 100}`;
      r.averageText = `${fmt(sum / n, 1)}%`;
      r.position = ranks.get(r.learnerId) ?? null;
      r.positionText = `${ordinal(r.position ?? 0)} / ${inClass}`;
    }
  } else {
    for (const r of results) {
      if (r.complete) {
        r.totalText = `${roundTo(r.sum as number, 0)} / ${subjects.length * 100}`;
        r.averageText = `${fmt((r.sum as number) / subjects.length, 1)}%`;
      } else {
        r.totalText = 'Pending';
        r.averageText = 'Pending';
      }
    }
  }
  return { learners: results, classComplete, inClass };
}

// Pending entries for one subject across a class: how many cells are still empty.
export function pendingForSubject(report: ReportType, learners: LearnerInput[], learningAreaId: string): number {
  return learners.reduce((a, l) => a + missingCount(report, l.marks[learningAreaId]), 0);
}

export const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
export function romanOrdinal(n: number): string {
  return ROMAN[n] ?? String(n);
}

// Shillings with thousands separators. Balance text on the report.
export function groupThousands(n: number): string {
  return Math.abs(Math.round(n))
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function balanceText(balance: number): string {
  const rounded = Math.round(balance);
  if (rounded === 0) return 'Nil';
  if (rounded > 0) return `UGX ${groupThousands(rounded)}`;
  return `Credit UGX ${groupThousands(rounded)}`;
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// "2026-09-07" becomes "Monday, 7 September 2026".
export function longDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return `${WEEKDAYS[dt.getUTCDay()]}, ${d} ${MONTHS[m - 1]} ${y}`;
}

const TITLES = new Set(['mr', 'mrs', 'ms', 'miss', 'dr', 'hon', 'prof', 'eng']);

// "Jane Nakato" becomes "J.N." Brackets and titles are left out.
export function initialsOf(fullName: string | null | undefined): string {
  if (!fullName) return '—';
  const words = fullName
    .replace(/\([^)]*\)/g, ' ')
    .split(/\s+/)
    .filter((w) => /^[A-Za-z]/.test(w))
    .filter((w) => !TITLES.has(w.replace(/\./g, '').toLowerCase()));
  return words.length ? words.map((w) => `${w[0].toUpperCase()}.`).join('') : '—';
}

// "S3" becomes "S.3". Used in ZIP and file names.
export function levelLabel(level: string): string {
  const m = /^([A-Za-z]+)(\d+)$/.exec(level);
  return m ? `${m[1]}.${m[2]}` : level;
}

// Spaces become underscores; characters that are not safe in a file name are dropped.
export function safeName(s: string): string {
  return s
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[\\/:*?"<>|]/g, '');
}

export function reportFileName(className: string, report: ReportType, ordinalNo: number, year: number, suffix?: string): string {
  const tail = suffix ? `_${safeName(suffix)}` : '';
  return `${safeName(className)}_${report}_Term-${romanOrdinal(ordinalNo)}_${year}${tail}.pdf`;
}

export function zipFileName(report: ReportType, ordinalNo: number, year: number, scope: string): string {
  return `${report}_Term-${romanOrdinal(ordinalNo)}_${year}_${safeName(scope)}.zip`;
}

export function reportTitle(report: ReportType, ordinalNo: number, year: number): string {
  const roman = romanOrdinal(ordinalNo);
  return report === 'MOT' ? `VISITATION DAY REPORT - MOT - TERM ${roman}, ${year}` : `END OF TERM ${roman} REPORT - EOT - ${year}`;
}

// The report id that the public verify token signs. It names the report, never the marks.
export function reportIdOf(report: ReportType, termId: string, learnerId: string): string {
  return `${report}|${termId}|${learnerId}`;
}
