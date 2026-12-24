import { attendanceRate, average, collectionRate, passRate, PASS_PERCENT } from './analytics.metrics';

describe('attendanceRate', () => {
  it('counts present and late as attended and leaves excused days out', () => {
    // 10 attended out of 12 counted days (excused ignored): 83.3%
    expect(attendanceRate({ present: 8, late: 2, absent: 2, excused: 3 })).toBe(83.3);
  });

  it('is null when nothing has been counted', () => {
    expect(attendanceRate({ present: 0, late: 0, absent: 0, excused: 4 })).toBeNull();
  });

  it('is 0 when every counted day is an absence', () => {
    expect(attendanceRate({ present: 0, late: 0, absent: 5, excused: 0 })).toBe(0);
  });
});

describe('collectionRate', () => {
  it('is the share of the amount invoiced that was paid, to one decimal', () => {
    expect(collectionRate(300000, 150000)).toBe(50);
    expect(collectionRate(3, 1)).toBe(33.3);
  });

  it('is null when nothing was invoiced', () => {
    expect(collectionRate(0, 0)).toBeNull();
  });
});

describe('passRate and average', () => {
  it('counts a mark at the pass mark as a pass', () => {
    expect(PASS_PERCENT).toBe(50);
    expect(passRate([40, 50, 70])).toBe(66.7);
  });

  it('is null with no approved cards', () => {
    expect(passRate([])).toBeNull();
    expect(average([])).toBeNull();
  });

  it('averages to one decimal', () => {
    expect(average([50, 60])).toBe(55);
    expect(average([1, 2])).toBe(1.5);
  });
});
