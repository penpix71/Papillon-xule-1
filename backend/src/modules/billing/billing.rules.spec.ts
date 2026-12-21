import { addDays, addMonths, billingPosition, cycleDueOn, kampalaToday, nextDueOn } from './billing.rules';

describe('kampalaToday', () => {
  it('uses the Kampala date, which is three hours ahead of UTC', () => {
    expect(kampalaToday(new Date('2026-12-20T20:59:00Z'))).toBe('2026-12-20');
    expect(kampalaToday(new Date('2026-12-20T21:00:00Z'))).toBe('2026-12-21');
  });
});

describe('addMonths and addDays', () => {
  it('moves whole months and clamps to the last day of a short month', () => {
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2026-11-15', 3)).toBe('2027-02-15');
    expect(addMonths('2026-12-01', 12)).toBe('2027-12-01');
  });

  it('moves days across a year end', () => {
    expect(addDays('2026-12-21', 30)).toBe('2027-01-20');
  });
});

describe('cycles', () => {
  it('puts cycle 0 on the start date and then every cycle length', () => {
    expect(cycleDueOn('2026-01-15', 3, 0)).toBe('2026-01-15');
    expect(cycleDueOn('2026-01-15', 3, 2)).toBe('2026-07-15');
  });

  it('finds the next cycle after today, and the start date when it is still ahead', () => {
    expect(nextDueOn('2026-01-15', 3, '2026-12-21')).toBe('2027-01-15');
    expect(nextDueOn('2026-01-15', 3, '2026-10-15')).toBe('2027-01-15');
    expect(nextDueOn('2027-03-01', 1, '2026-12-21')).toBe('2027-03-01');
  });
});

describe('billingPosition', () => {
  const today = '2026-12-21';

  it('is paid when nothing is owed', () => {
    expect(billingPosition({ today, invoices: [], graceExtendedUntil: null }).state).toBe('paid');
    const settled = [{ dueOn: '2026-11-01', amount: 100, amountPaid: 100 }];
    expect(billingPosition({ today, invoices: settled, graceExtendedUntil: null })).toMatchObject({ state: 'paid', balance: 0 });
  });

  it('is due on the day an invoice falls due, and not yet overdue', () => {
    const r = billingPosition({ today, invoices: [{ dueOn: today, amount: 100, amountPaid: 0 }], graceExtendedUntil: null });
    expect(r).toMatchObject({ state: 'due', balance: 100, oldestDueOn: today, daysLeft: null });
  });

  it('gives 30 days of grace from the day after the due date', () => {
    const r = billingPosition({ today, invoices: [{ dueOn: '2026-12-20', amount: 100, amountPaid: 0 }], graceExtendedUntil: null });
    expect(r).toMatchObject({ state: 'grace', graceEnds: '2027-01-19', daysLeft: 29 });
  });

  it('is still in grace on the last day of the 30 days, and frozen the day after', () => {
    const lastDay = billingPosition({ today, invoices: [{ dueOn: '2026-11-21', amount: 100, amountPaid: 0 }], graceExtendedUntil: null });
    expect(lastDay).toMatchObject({ state: 'grace', graceEnds: '2026-12-21', daysLeft: 0 });
    const frozen = billingPosition({ today, invoices: [{ dueOn: '2026-11-20', amount: 100, amountPaid: 0 }], graceExtendedUntil: null });
    expect(frozen).toMatchObject({ state: 'frozen', graceEnds: '2026-12-20' });
  });

  it('measures from the oldest unpaid invoice, even when newer ones are fine', () => {
    const invoices = [
      { dueOn: '2026-10-01', amount: 100, amountPaid: 100 },
      { dueOn: '2026-11-01', amount: 100, amountPaid: 40 },
      { dueOn: '2026-12-01', amount: 100, amountPaid: 0 },
    ];
    const r = billingPosition({ today, invoices, graceExtendedUntil: null });
    expect(r).toMatchObject({ state: 'frozen', balance: 160, oldestDueOn: '2026-11-01' });
  });

  it('returns to paid as soon as the balance is cleared, even when it was frozen', () => {
    const invoices = [{ dueOn: '2026-09-01', amount: 100, amountPaid: 100 }];
    expect(billingPosition({ today, invoices, graceExtendedUntil: null }).state).toBe('paid');
  });

  it('lets the owner extend the allowance, and ignores an extension that is earlier than the normal one', () => {
    const overdue = [{ dueOn: '2026-09-01', amount: 100, amountPaid: 0 }];
    expect(billingPosition({ today, invoices: overdue, graceExtendedUntil: '2027-02-15' })).toMatchObject({ state: 'grace', graceEnds: '2027-02-15' });
    expect(billingPosition({ today, invoices: overdue, graceExtendedUntil: '2026-09-15' })).toMatchObject({ state: 'frozen', graceEnds: '2026-10-01' });
  });
});
