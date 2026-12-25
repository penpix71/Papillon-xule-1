import { computePayslip, payeOn, periodBounds, percentOf } from './payroll.calc';

describe('PAYE bands (from 1 July 2026)', () => {
  it('is nil up to and including 335,000', () => {
    expect(payeOn(0)).toBe(0);
    expect(payeOn(335_000)).toBe(0);
  });

  it('charges 20% from 335,001 up to 410,000', () => {
    expect(payeOn(335_001)).toBe(0); // 1 shilling at 20% rounds down to 0
    expect(payeOn(410_000)).toBe(15_000); // 75,000 at 20%
  });

  it('charges 25% from 410,001 up to 485,000', () => {
    expect(payeOn(427_500)).toBe(19_375); // 15,000 + 17,500 at 25%
    expect(payeOn(485_000)).toBe(33_750); // 15,000 + 75,000 at 25%
  });

  it('charges 30% from 485,001 up to 10,000,000', () => {
    expect(payeOn(485_001)).toBe(33_750);
    expect(payeOn(10_000_000)).toBe(2_888_250); // 33,750 + 9,515,000 at 30%
  });

  it('charges 40% above 10,000,000', () => {
    expect(payeOn(10_000_001)).toBe(2_888_250);
    expect(payeOn(10_000_100)).toBe(2_888_290);
  });
});

describe('rounding', () => {
  it('rounds each percentage down to the whole shilling', () => {
    expect(percentOf(1001, 5)).toBe(50); // 50.05
    expect(percentOf(1001, 10)).toBe(100); // 100.1
  });
});

describe('computePayslip', () => {
  it('works out gross, NSSF, PAYE and net for a worked example', () => {
    const p = computePayslip({ basicPay: 400_000, allowances: [{ name: 'Housing', amount: 50_000 }], localServiceTax: 0 });
    expect(p.gross).toBe(450_000);
    expect(p.nssfEmployee).toBe(22_500);
    expect(p.nssfEmployer).toBe(45_000);
    expect(p.taxableIncome).toBe(427_500);
    expect(p.paye).toBe(19_375);
    expect(p.deductions).toBe(41_875);
    expect(p.netPay).toBe(408_125);
  });

  it('takes the local service tax off net pay but not off gross', () => {
    const p = computePayslip({ basicPay: 400_000, allowances: [{ name: 'Housing', amount: 50_000 }], localServiceTax: 5_000 });
    expect(p.gross).toBe(450_000);
    expect(p.netPay).toBe(403_125);
  });

  it('keeps every figure a whole number', () => {
    const p = computePayslip({ basicPay: 1_001_003, allowances: [{ name: 'Transport', amount: 333 }], localServiceTax: 0 });
    for (const v of Object.values(p)) expect(Number.isInteger(v)).toBe(true);
  });
});

describe('periodBounds', () => {
  it('gives the first and last day of a month', () => {
    expect(periodBounds('2026-12')).toEqual({ first: '2026-12-01', last: '2026-12-31' });
    expect(periodBounds('2026-02')).toEqual({ first: '2026-02-01', last: '2026-02-28' });
  });

  it('knows about leap years', () => {
    expect(periodBounds('2028-02').last).toBe('2028-02-29');
  });
});
