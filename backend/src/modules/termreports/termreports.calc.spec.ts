import {
  aoiText,
  balanceText,
  checkMarkValue,
  computeClass,
  computeSubject,
  DEFAULT_REPORT_GRADES,
  editableFields,
  fmt,
  gradeFor,
  gradeKeyRows,
  groupThousands,
  initialsOf,
  levelLabel,
  longDate,
  markText,
  mergedAoi,
  ordinal,
  Paper,
  paperInitials,
  pendingByPaper,
  pendingForSubject,
  rankByTotal,
  reportFileName,
  reportTitle,
  requiredFields,
  missingCount,
  roundTo,
  romanOrdinal,
  zipFileName,
  EMPTY_MARKS,
  RawMarks,
} from './termreports.calc';

// The AOIs with the same value on both papers. The merged AOI is then that same value.
const sameAoi = (a1: number | null, a2: number | null, a3: number | null): Partial<RawMarks> => ({
  aoi1_p1: a1,
  aoi1_p2: a1,
  aoi2_p1: a2,
  aoi2_p2: a2,
  aoi3_p1: a3,
  aoi3_p2: a3,
});

// A complete row: every AOI is 3 on both papers, every mark is 100, unless overridden.
const full = (over: Partial<RawMarks> = {}): RawMarks => ({ ...EMPTY_MARKS, ...sameAoi(3, 3, 3), mot1: 100, mot2: 100, eot1: 100, eot2: 100, ...over });

describe('grades (report key, thresholds on the decimal total)', () => {
  it.each([
    [100, 'A'],
    [85, 'A'],
    [84.99999999999999, 'A'], // float noise must not drop a total of 85 to B
    [84.99, 'B'],
    [84.5, 'B'],
    [70, 'B'],
    [69.99, 'C'],
    [60, 'C'],
    [59.99, 'D'],
    [40, 'D'],
    [39.99, 'E'],
    [0, 'E'],
  ])('total %p is grade %s', (total, grade) => {
    expect(gradeFor(total, DEFAULT_REPORT_GRADES).grade).toBe(grade);
  });

  it('gives the descriptor that goes with the grade', () => {
    expect(gradeFor(81.5)).toEqual({ grade: 'B', descriptor: 'Outstanding' });
    expect(gradeFor(12)).toEqual({ grade: 'E', descriptor: 'Below Basic' });
  });

  it('prints the key with the ranges the school sees', () => {
    expect(gradeKeyRows().map((r) => `${r.range} ${r.grade} ${r.descriptor}`)).toEqual([
      '85-100 A Exceptional',
      '70-84 B Outstanding',
      '60-69 C Satisfactory',
      '40-59 D Basic',
      '0-39 E Below Basic',
    ]);
  });

  it('uses a school key when one is given', () => {
    const key = [
      { min: 50, grade: 'P', descriptor: 'Pass' },
      { min: 0, grade: 'F', descriptor: 'Fail' },
    ];
    expect(gradeFor(49.9, key).grade).toBe('F');
    expect(gradeFor(50, key).grade).toBe('P');
  });
});

describe('merged AOI (the subject AOI is the average of the two papers)', () => {
  it('is the exact average of the two papers, for each AOI', () => {
    const m = full({ aoi1_p1: 2.6, aoi1_p2: 2.4, aoi2_p1: 2.9, aoi2_p2: 3, aoi3_p1: 2.7, aoi3_p2: 2.8 });
    expect(mergedAoi(m, 1)).toBe(2.5);
    expect(mergedAoi(m, 2)).toBe(2.95);
    expect(mergedAoi(m, 3)).toBe(2.75);
  });

  it('is pending (null) until both papers have entered it', () => {
    expect(mergedAoi(full({ aoi1_p2: null }), 1)).toBeNull();
    expect(mergedAoi(full({ aoi1_p1: null }), 1)).toBeNull();
    expect(mergedAoi(EMPTY_MARKS, 1)).toBeNull();
  });

  it('is shown with two decimals at most, no trailing zeros, and "Pending" when missing', () => {
    expect(aoiText(2.5)).toBe('2.5');
    expect(aoiText(2.95)).toBe('2.95');
    expect(aoiText(3)).toBe('3');
    expect(aoiText(2.75)).toBe('2.75');
    expect(aoiText(null)).toBe('Pending');
    expect(aoiText(undefined)).toBe('Pending');
  });

  it('feeds Avg, Out of 20 and the total, so one paper alone leaves the subject pending', () => {
    const c = computeSubject('MOT', full({ aoi1_p2: null }));
    expect(c.aoi1).toBeNull();
    expect(c.avg).toBeNull();
    expect(c.out20).toBeNull();
    expect(c.total).toBeNull();
    expect(c.grade).toBeNull();
    // Paper 2's MOT marks are still computed on their own.
    expect(c.paper2Out80).toBeCloseTo(80, 10);
  });
});

describe('subject calculation', () => {
  it('MOT: Avg is out of 3 from the merged AOIs, Out of 20 is Avg / 3 * 20, Out of 80 is the mean of the two papers', () => {
    // Mathematics: AOI 1 is 3 on both papers, AOI 2 is 2.9 on both papers. MOT 95 and 92.
    const c = computeSubject('MOT', full({ aoi2_p1: 2.9, aoi2_p2: 2.9, mot1: 95, mot2: 92 }));
    expect(c.avg).toBeCloseTo(2.95, 10);
    expect(c.out20).toBeCloseTo((2.95 / 3) * 20, 10);
    expect(c.out80).toBeCloseTo((95 * 0.8 + 92 * 0.8) / 2, 10);
    expect(fmt(c.out20, 1)).toBe('19.7');
    expect(fmt(c.total, 1)).toBe('94.5');
    expect(c.grade).toBe('A');
  });

  it('MOT ignores AOI 3 and the EOT marks', () => {
    const c = computeSubject('MOT', full({ ...sameAoi(2, 2, null), eot1: null, eot2: null, mot1: 50, mot2: 50 }));
    expect(c.total).not.toBeNull();
    expect(c.total).toBeCloseTo((2 / 3) * 20 + 40, 10);
  });

  it('EOT: Avg uses the merged AOI 1, AOI 2 and AOI 3', () => {
    const c = computeSubject('EOT', full({ ...sameAoi(2.6, 3, 2.9), mot1: 100, mot2: 100, eot1: 81, eot2: 76 }));
    expect(c.avg).toBeCloseTo(8.5 / 3, 10);
    // MOT exam 80, EOT exam 62.8, balanced equally: 71.4.
    expect(c.out80).toBeCloseTo(71.4, 10);
  });

  it('EOT merged AOIs are exact, and the total is rounded only for display', () => {
    // Paper 1 and paper 2 AOIs differ, so the merged values are the averages: 2.5, 2.95 and 2.75.
    const m = full({ aoi1_p1: 2.6, aoi1_p2: 2.4, aoi2_p1: 2.9, aoi2_p2: 3, aoi3_p1: 2.7, aoi3_p2: 2.8, mot1: 13, mot2: 17, eot1: 20, eot2: 23 });
    const c = computeSubject('EOT', m);
    expect(c.aoi1).toBe(2.5);
    expect(c.aoi2).toBe(2.95);
    expect(c.aoi3).toBe(2.75);
    expect(c.avg).toBeCloseTo(8.2 / 3, 10);
    expect(c.out20).toBeCloseTo((8.2 / 3 / 3) * 20, 10);
    expect(c.motOut80).toBeCloseTo(12, 10); // (13 and 17 per cent of 80) averaged
    expect(c.out80).toBeCloseTo(14.6, 10); // 12 * 0.5 + 17.2 * 0.5
    expect(c.total).toBeCloseTo(18.2222 + 14.6, 3);
    expect(fmt(c.out20, 1)).toBe('18.2');
    expect(fmt(c.total, 1)).toBe('32.8');
  });

  it('EOT out of 80 balances the MOT and EOT exams equally', () => {
    const c = computeSubject('EOT', full({ mot1: 60, mot2: 60, eot1: 100, eot2: 100 }));
    expect(c.motOut80).toBeCloseTo(48, 10); // 60 per paper is 48 out of 80
    expect(c.paper1Out80).toBeCloseTo(80, 10); // the EOT paper alone
    expect(c.out80).toBeCloseTo(64, 10); // (48 + 80) / 2
  });

  it('documents the sample difference: EOT English shows 81.7 from exact values, not the sample 81.5', () => {
    // The sample rounds Avg to 2.8 before Out of 20. The brief says use exact values, so this is 81.7.
    // MOT and EOT papers are identical in the sample, so the balanced 80 equals the sample's 62.8.
    const c = computeSubject('EOT', full({ ...sameAoi(2.6, 3, 2.9), mot1: 81, mot2: 76, eot1: 81, eot2: 76 }));
    expect(fmt(c.out20, 1)).toBe('18.9');
    expect(fmt(c.total, 1)).toBe('81.7');
  });

  it('merged Out of 80 for EOT matches the sample History row', () => {
    const c = computeSubject('EOT', full({ mot1: 100, mot2: 96, eot1: 100, eot2: 96 }));
    expect(fmt(c.out80, 1)).toBe('78.4');
  });

  it('returns nulls for the parts that need a missing mark', () => {
    // Avg and Out of 20 need only the merged AOIs. Out of 80, Total and Grade need both MOT papers.
    const c = computeSubject('MOT', { ...EMPTY_MARKS, ...sameAoi(2, 2, null), mot1: 50 });
    expect(c.avg).toBe(2);
    expect(c.out20).toBeCloseTo((2 / 3) * 20, 10);
    expect(c.out80).toBeNull();
    expect(c.total).toBeNull();
    expect(c.grade).toBeNull();
  });
});

describe('required fields and pending counts', () => {
  it('MOT needs 6 values (AOI 1-2 for each paper, and the two MOT marks); EOT needs 10', () => {
    expect(requiredFields('MOT')).toHaveLength(6);
    expect(requiredFields('EOT')).toHaveLength(10);
    expect(missingCount('MOT', null)).toBe(6);
    expect(missingCount('EOT', EMPTY_MARKS)).toBe(10);
    expect(missingCount('MOT', full())).toBe(0);
    expect(missingCount('EOT', full())).toBe(0);
  });

  it('counts empty entries for a subject across a class', () => {
    const learners = [
      { learnerId: 'a', marks: { s1: full() } },
      { learnerId: 'b', marks: { s1: { ...full(), mot2: null } } },
      { learnerId: 'c', marks: {} },
    ];
    expect(pendingForSubject('MOT', learners, 's1')).toBe(1 + 6);
  });
});

describe('per paper access, pending and initials', () => {
  const P1 = new Set<Paper>([1]);
  const P2 = new Set<Paper>([2]);
  const BOTH = new Set<Paper>([1, 2]);
  const NONE = new Set<Paper>();

  it('a paper 1 teacher writes only paper 1 AOIs and marks in the MOT stage, not paper 2', () => {
    expect(editableFields('mot', P1, NONE)).toEqual(['aoi1_p1', 'aoi2_p1', 'mot1']);
    expect(editableFields('mot', P2, NONE)).toEqual(['aoi1_p2', 'aoi2_p2', 'mot2']);
  });

  it('nobody with no paper can write anything, even when a paper is unlocked', () => {
    expect(editableFields('mot', NONE, NONE)).toEqual([]);
    expect(editableFields('closed', NONE, BOTH)).toEqual([]);
  });

  it('in the EOT stage each paper writes its own AOI 3 and EOT mark; the MOT marks are read only', () => {
    expect(editableFields('eot', P1, NONE)).toEqual(['aoi3_p1', 'eot1']);
    expect(editableFields('eot', BOTH, NONE)).toEqual(['aoi3_p1', 'eot1', 'aoi3_p2', 'eot2']);
  });

  it('an unlock reopens only that paper: its AOI 1-2 and MOT mark, once EOT has opened', () => {
    expect(editableFields('closed', P1, new Set<Paper>([1]))).toEqual(['aoi1_p1', 'aoi2_p1', 'mot1']);
    // Paper 2 is unlocked, but this teacher only has paper 1: nothing of paper 1 opens.
    expect(editableFields('eot', P1, new Set<Paper>([2]))).toEqual(['aoi3_p1', 'eot1']);
    // A teacher of both papers, with only paper 2 unlocked: paper 2 MOT fields open, paper 1 stays read only.
    expect(editableFields('eot', BOTH, new Set<Paper>([2]))).toEqual(['aoi3_p1', 'eot1', 'aoi1_p2', 'aoi2_p2', 'mot2', 'aoi3_p2', 'eot2']);
  });

  it('pending counts are split by paper', () => {
    expect(pendingByPaper('MOT', null)).toEqual({ p1: 3, p2: 3 });
    expect(pendingByPaper('EOT', EMPTY_MARKS)).toEqual({ p1: 5, p2: 5 });
    expect(pendingByPaper('EOT', full())).toEqual({ p1: 0, p2: 0 });
    expect(pendingByPaper('MOT', { ...full(), mot2: null })).toEqual({ p1: 0, p2: 1 });
    expect(pendingByPaper('MOT', { ...full(), aoi1_p2: null })).toEqual({ p1: 0, p2: 1 });
  });

  it('paper initials join with " / " when a paper has more than one teacher', () => {
    expect(paperInitials(['Joan Nakato', 'Peter Okello'])).toBe('J.N. / P.O.');
    expect(paperInitials(['Peter Okello', 'Joan Nakato'])).toBe('J.N. / P.O.');
    expect(paperInitials(['Mary Atim'])).toBe('M.A.');
    expect(paperInitials([])).toBe('—');
    expect(paperInitials([null, undefined])).toBe('—');
  });
});

describe('mark validation', () => {
  it('refuses AOI outside 0 to 3, per paper', () => {
    expect(checkMarkValue('aoi3_p1', 3.1)).toBe('AOI 3 for P1 must be between 0 and 3');
    expect(checkMarkValue('aoi1_p2', -0.5)).toBe('AOI 1 for P2 must be between 0 and 3');
    expect(checkMarkValue('aoi2_p1', 3)).toBeNull();
    expect(checkMarkValue('aoi2_p2', 2.6)).toBeNull();
  });

  it('refuses an AOI with more than one decimal place', () => {
    expect(checkMarkValue('aoi1_p1', 2.55)).toBe('AOI 1 for P1 can have one decimal place at most');
  });

  it('refuses a mark above 100 with a clear message', () => {
    expect(checkMarkValue('mot1', 101)).toBe('MOT for P1 is above 100');
    expect(checkMarkValue('eot1', 101)).toBe('EOT for P1 is above 100');
    expect(checkMarkValue('eot2', 100)).toBeNull();
    expect(checkMarkValue('mot2', -1)).toBe('MOT for P2 must be between 0 and 100');
  });

  it('allows one decimal at most, and null clears a mark', () => {
    expect(checkMarkValue('mot1', 81.5)).toBeNull();
    expect(checkMarkValue('mot1', 81.55)).toBe('MOT for P1 can have one decimal place at most');
    expect(checkMarkValue('eot1', null)).toBeNull();
  });
});

describe('ranking and ordinals', () => {
  it('shares a rank for ties (1st, 1st, 3rd)', () => {
    const r = rankByTotal([
      { id: 'a', total: 94.1 },
      { id: 'b', total: 94.1 },
      { id: 'c', total: 90 },
    ]);
    expect([r.get('a'), r.get('b'), r.get('c')]).toEqual([1, 1, 3]);
  });

  it('treats totals that differ only by float noise as equal', () => {
    const r = rankByTotal([
      { id: 'a', total: 0.1 + 0.2 },
      { id: 'b', total: 0.3 },
    ]);
    expect(r.get('a')).toBe(1);
    expect(r.get('b')).toBe(1);
  });

  it.each([
    [1, '1st'],
    [2, '2nd'],
    [3, '3rd'],
    [4, '4th'],
    [11, '11th'],
    [12, '12th'],
    [13, '13th'],
    [15, '15th'],
    [21, '21st'],
    [22, '22nd'],
    [23, '23rd'],
    [101, '101st'],
    [111, '111th'],
  ])('%p is %s', (n, text) => {
    expect(ordinal(n)).toBe(text);
  });
});

describe('class result: totals, averages and positions', () => {
  const subjects = [
    { learningAreaId: 's1', name: 'Mathematics', paper1Initials: 'P.O.', paper2Initials: 'P.O. / J.N.' },
    { learningAreaId: 's2', name: 'English', paper1Initials: 'J.N.', paper2Initials: 'J.N.' },
  ];

  it('shows totals and positions once the whole class is complete', () => {
    // A and B both score 100 in each subject. C scores 60 in each.
    const c = full({ mot1: 50, mot2: 50 });
    const res = computeClass(
      'MOT',
      subjects,
      [
        { learnerId: 'A', marks: { s1: full({ mot1: 100, mot2: 100 }), s2: full({ mot1: 100, mot2: 100 }) } },
        { learnerId: 'B', marks: { s1: full({ mot1: 100, mot2: 100 }), s2: full({ mot1: 100, mot2: 100 }) } },
        { learnerId: 'C', marks: { s1: c, s2: c } },
      ],
    );
    expect(res.classComplete).toBe(true);
    expect(res.inClass).toBe(3);
    const [a, b, cc] = res.learners;
    expect(a.totalText).toBe('200 / 200');
    expect(a.averageText).toBe('100.0%');
    expect(cc.totalText).toBe('120 / 200');
    expect(cc.averageText).toBe('60.0%');
    expect(a.positionText).toBe('1st / 3');
    expect(b.positionText).toBe('1st / 3');
    expect(cc.positionText).toBe('3rd / 3');
  });

  it('shows Pending for positions when one learner is incomplete, but keeps complete learners totals', () => {
    const res = computeClass(
      'MOT',
      subjects,
      [
        { learnerId: 'A', marks: { s1: full(), s2: full() } },
        { learnerId: 'B', marks: { s1: full(), s2: { ...full(), mot2: null } } },
      ],
    );
    expect(res.classComplete).toBe(false);
    expect(res.learners[0].totalText).toBe('200 / 200');
    expect(res.learners[0].positionText).toBe('Pending');
    expect(res.learners[1].totalText).toBe('Pending');
    expect(res.learners[1].averageText).toBe('Pending');
    expect(res.learners[1].missing).toBe(1);
  });

  it('a learner with no subjects is not complete', () => {
    const res = computeClass('MOT', [], [{ learnerId: 'A', marks: {} }]);
    expect(res.learners[0].complete).toBe(false);
  });

  it('total uses the rounded sum and average uses sum / (subjects * 100)', () => {
    // Sample EOT row sums: 903.6 across 10 subjects, shown as 904 / 1000 and 90.4%.
    expect(roundTo(903.6, 0)).toBe(904);
    expect(fmt(903.6 / 10, 1)).toBe('90.4');
  });
});

describe('formatting and names', () => {
  it('formats the next term date like the sample', () => {
    expect(longDate('2026-09-07')).toBe('Monday, 7 September 2026');
  });

  it('shows the fees balance as Nil, UGX, or a credit', () => {
    expect(balanceText(0)).toBe('Nil');
    expect(balanceText(123000)).toBe('UGX 123,000');
    expect(balanceText(-5000)).toBe('Credit UGX 5,000');
    expect(groupThousands(1234567)).toBe('1,234,567');
  });

  it('builds initials for the Init. column', () => {
    expect(initialsOf('Jane Nakato')).toBe('J.N.');
    expect(initialsOf('Mr. Robert Kato')).toBe('R.K.');
    expect(initialsOf('Subject Teacher (demo)')).toBe('S.T.');
    expect(initialsOf(null)).toBe('—');
  });

  it('builds file and ZIP names', () => {
    expect(reportFileName('S.2 East', 'MOT', 2, 2026)).toBe('S.2_East_MOT_Term-II_2026.pdf');
    expect(reportFileName('S.2 East', 'EOT', 2, 2026, 'ADM-9')).toBe('S.2_East_EOT_Term-II_2026_ADM-9.pdf');
    expect(zipFileName('EOT', 2, 2026, 'S.2')).toBe('EOT_Term-II_2026_S.2.zip');
    expect(romanOrdinal(3)).toBe('III');
    expect(levelLabel('S2')).toBe('S.2');
    expect(levelLabel('Nursery')).toBe('Nursery');
  });

  it('titles the two reports', () => {
    expect(reportTitle('MOT', 2, 2026)).toBe('VISITATION DAY REPORT - MOT - TERM II, 2026');
    expect(reportTitle('EOT', 2, 2026)).toBe('END OF TERM II REPORT - EOT - 2026');
  });

  it('shows marks as typed and averages to two decimals', () => {
    expect(markText(3)).toBe('3');
    expect(markText(2.6)).toBe('2.6');
    expect(fmt(2.95, 2)).toBe('2.95');
    expect(fmt(8.5 / 3, 2)).toBe('2.83');
    expect(roundTo(2.675, 2)).toBe(2.68);
    expect(markText(null)).toBe('');
  });
});
