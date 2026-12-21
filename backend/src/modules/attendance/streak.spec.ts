import { absenceRun } from './streak';

describe('absenceRun', () => {
  it('counts consecutive absences from the newest day and reports the oldest as the start', () => {
    const run = absenceRun([
      { date: '2026-12-18', status: 'absent' },
      { date: '2026-12-17', status: 'absent' },
      { date: '2026-12-16', status: 'absent' },
      { date: '2026-12-15', status: 'late' },
    ]);
    expect(run).toEqual({ length: 3, startDate: '2026-12-16' });
  });

  it('stops at the first day that was not absent', () => {
    expect(absenceRun([{ date: '2026-12-18', status: 'absent' }, { date: '2026-12-17', status: 'present' }, { date: '2026-12-16', status: 'absent' }])).toEqual({
      length: 1,
      startDate: '2026-12-18',
    });
  });

  it('is empty when the newest day was present', () => {
    expect(absenceRun([{ date: '2026-12-18', status: 'present' }])).toEqual({ length: 0, startDate: null });
  });
});
