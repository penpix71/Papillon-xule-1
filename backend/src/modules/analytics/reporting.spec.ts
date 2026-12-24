import { BOARD_BASIS, csvRows, headlines, Overview, toCsv } from './reporting';

const base = (): Overview => ({
  school: 'Test School',
  term: { id: 't1', name: 'Term 1', startsOn: '2026-02-01', endsOn: '2026-04-30', isClosed: false },
  asOf: '2026-03-10',
  frozen: false,
  enrolment: {
    activeLearners: 3,
    female: 2,
    male: 1,
    day: 2,
    boarding: 1,
    byClass: [{ classId: 'c1', className: 'S.1A', active: 3, female: 2, male: 1 }],
  },
  attendance: {
    daysRecorded: 10,
    rate: 92.5,
    present: 37,
    late: 0,
    absent: 3,
    excused: 0,
    byClass: [{ classId: 'c1', className: 'S.1A', rate: 92.5, present: 37, late: 0, absent: 3, excused: 0 }],
  },
  academics: {
    held: false,
    approvedCards: 2,
    draftCards: 1,
    passMark: 50,
    passRate: 50,
    averagePercent: 55,
    byClass: [{ classId: 'c1', className: 'S.1A', approved: 2, averagePercent: 55, passRate: 50 }],
    byArea: [{ code: 'ENG', name: 'English', cards: 2, averagePercent: 55 }],
  },
  fees: {
    held: false,
    invoices: 3,
    amountDue: 300000,
    amountPaid: 150000,
    balance: 150000,
    collectionRate: 50,
    unpaid: 1,
    partPaid: 1,
    paid: 1,
    byClass: [{ classId: 'c1', className: 'S.1A', amountDue: 300000, amountPaid: 150000, balance: 150000, collectionRate: 50 }],
  },
});

describe('headlines', () => {
  it('states each section in plain sentences', () => {
    const lines = headlines(base());
    expect(lines).toContain('Enrolment: 3 active learners (2 female, 1 male).');
    expect(lines).toContain('Attendance: 92.5% over 10 recorded school days.');
    expect(lines).toContain('Academic results: 2 approved report cards, pass rate 50% at 50%, average 55%. 1 still in draft.');
    expect(lines).toContain('Fees: UGX 150,000 collected of UGX 300,000 invoiced (50%). 2 invoices still have a balance.');
  });

  it('says so when results and fees are held, and leaves out sections the viewer cannot see', () => {
    const ov = base();
    ov.frozen = true;
    ov.academics = { held: true };
    ov.fees = { held: true };
    ov.enrolment = null;
    ov.attendance = null;
    const lines = headlines(ov);
    expect(lines).toEqual(['Academic results: held while the subscription is frozen.', 'Fees: held while the subscription is frozen.']);
  });

  it('reports no attendance when no register exists yet', () => {
    const ov = base();
    ov.attendance = { ...ov.attendance!, rate: null, daysRecorded: 0 };
    expect(headlines(ov)).toContain('Attendance: no registers recorded for this term yet.');
  });
});

describe('csvRows and toCsv', () => {
  it('writes one row per figure under a header', () => {
    const rows = csvRows(base());
    expect(rows[0]).toEqual(['section', 'scope', 'metric', 'value']);
    expect(rows).toContainEqual(['enrolment', 'school', 'active learners', 3]);
    expect(rows).toContainEqual(['fees', 'S.1A', 'balance UGX', 150000]);
  });

  it('quotes cells that contain commas or quotes', () => {
    const text = toCsv([
      ['section', 'scope', 'metric', 'value'],
      ['academics', 'Maths, senior "A"', 'average %', 55],
    ]);
    expect(text.split('\n')[1]).toBe('academics,"Maths, senior ""A""",average %,55');
  });

  it('writes an empty cell for a missing value', () => {
    expect(toCsv([['a', 'b'], ['x', null]]).split('\n')[1]).toBe('x,');
  });
});

describe('BOARD_BASIS', () => {
  it('states the pass mark used by the pack', () => {
    expect(BOARD_BASIS.some((line) => line.includes('50%'))).toBe(true);
  });
});
