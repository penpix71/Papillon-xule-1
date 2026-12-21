import { GradeBand, gradeFor, round1 } from '../../common/util';

export interface CalcAssessment {
  id: string;
  learningAreaId: string;
  weight: number;
  maxScore: number;
}

export interface CalcMark {
  assessmentId: string;
  learnerId: string;
  score: number | null;
  absent: boolean;
}

export interface CalcLine {
  learningAreaId: string;
  percent: number;
  grade: string;
}

export interface CalcResult {
  learnerId: string;
  lines: CalcLine[];
  overallPercent: number;
  overallGrade: string;
}

// Weighted subject percent. Absent counts as 0. Weights are normalised, so 20 and 30 behave like 40 and 60.
export function subjectPercent(items: { weight: number; maxScore: number; score: number | null }[]): number {
  const totalWeight = items.reduce((s, i) => s + i.weight, 0);
  if (totalWeight === 0) return 0;
  const weighted = items.reduce((s, i) => s + i.weight * ((i.score ?? 0) / i.maxScore), 0);
  return round1((weighted / totalWeight) * 100);
}

// Overall is the mean of the subject percents. Each learner gets one line per learning area.
export function computeResults(
  assessments: CalcAssessment[],
  marks: CalcMark[],
  learnerIds: string[],
  bands: GradeBand[],
): CalcResult[] {
  const byArea = new Map<string, CalcAssessment[]>();
  for (const a of assessments) {
    byArea.set(a.learningAreaId, [...(byArea.get(a.learningAreaId) ?? []), a]);
  }
  const markOf = new Map(marks.map((m) => [`${m.assessmentId}|${m.learnerId}`, m]));

  return learnerIds.map((learnerId) => {
    const lines: CalcLine[] = [];
    for (const [learningAreaId, items] of byArea) {
      const percent = subjectPercent(
        items.map((a) => {
          const m = markOf.get(`${a.id}|${learnerId}`);
          return { weight: a.weight, maxScore: a.maxScore, score: m && !m.absent ? m.score : null };
        }),
      );
      lines.push({ learningAreaId, percent, grade: gradeFor(percent, bands) });
    }
    const overallPercent = lines.length ? round1(lines.reduce((s, l) => s + l.percent, 0) / lines.length) : 0;
    return { learnerId, lines, overallPercent, overallGrade: gradeFor(overallPercent, bands) };
  });
}

// Equal overall percents share a position, and the next position skips (1, 1, 3).
export function rankPositions(results: { learnerId: string; overallPercent: number }[]): Map<string, number> {
  const sorted = [...results].sort((a, b) => b.overallPercent - a.overallPercent);
  const out = new Map<string, number>();
  sorted.forEach((r, i) => {
    const prev = sorted[i - 1];
    out.set(r.learnerId, prev && prev.overallPercent === r.overallPercent ? (out.get(prev.learnerId) as number) : i + 1);
  });
  return out;
}
