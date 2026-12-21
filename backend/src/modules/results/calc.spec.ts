import { computeResults, rankPositions, subjectPercent } from './calc';
import { DEFAULT_GRADE_BANDS } from '../../common/util';

describe('subjectPercent', () => {
  it('normalises weights, so 20 and 30 behave like 40 and 60', () => {
    const a = subjectPercent([
      { weight: 20, maxScore: 50, score: 40 },
      { weight: 30, maxScore: 100, score: 60 },
    ]);
    const b = subjectPercent([
      { weight: 40, maxScore: 50, score: 40 },
      { weight: 60, maxScore: 100, score: 60 },
    ]);
    expect(a).toBe(b);
  });

  it('counts an absent (null) score as zero', () => {
    expect(subjectPercent([{ weight: 100, maxScore: 100, score: null }])).toBe(0);
  });
});

describe('computeResults', () => {
  it('gives one line per learning area and a mean overall', () => {
    const [r] = computeResults(
      [
        { id: 'a1', learningAreaId: 'mth', weight: 100, maxScore: 100 },
        { id: 'a2', learningAreaId: 'eng', weight: 100, maxScore: 100 },
      ],
      [
        { assessmentId: 'a1', learnerId: 'L1', score: 80, absent: false },
        { assessmentId: 'a2', learnerId: 'L1', score: 60, absent: false },
      ],
      ['L1'],
      DEFAULT_GRADE_BANDS,
    );
    expect(r.lines.map((l) => l.percent)).toEqual([80, 60]);
    expect(r.overallPercent).toBe(70);
    expect(r.overallGrade).toBe('C3');
  });
});

describe('rankPositions', () => {
  it('shares a position on a tie and skips the next one', () => {
    const pos = rankPositions([
      { learnerId: 'A', overallPercent: 80 },
      { learnerId: 'B', overallPercent: 70 },
      { learnerId: 'C', overallPercent: 70 },
      { learnerId: 'D', overallPercent: 50 },
    ]);
    expect(pos.get('A')).toBe(1);
    expect(pos.get('B')).toBe(2);
    expect(pos.get('C')).toBe(2);
    expect(pos.get('D')).toBe(4);
  });
});
