// Payroll arithmetic. Pure functions, so they can be unit tested without a database.
//
// Rounding rule: every amount is a whole number of shillings (UGX). Each percentage is worked out as
// floor(amount * percent / 100) on integers, so every line is rounded DOWN to the whole shilling.
// Each PAYE band is rounded down on its own, then the bands are added together.
//
// Uganda figures. Checked against published 2026 sources (July 2026 PAYE change, NSSF rates).
// Confirm each one with URA or the school's accountant before the first live pay run.

// Employee NSSF contribution, as a percentage of gross pay. Checked: 5%.
export const NSSF_EMPLOYEE_PERCENT = 5;

// Employer NSSF contribution, as a percentage of gross pay. Checked: 10%.
// It is a cost to the school. It is never taken from the staff member's pay.
export const NSSF_EMPLOYER_PERCENT = 10;

// Whether the employee's NSSF contribution is taken off gross pay before PAYE is worked out.
// Sources agree on the 5% rate but differ on this point, so the accountant should confirm it.
export const NSSF_DEDUCTIBLE_BEFORE_PAYE = true;

// Monthly PAYE bands for residents from 1 July 2026 (Income Tax (Amendment) Act 2026).
// `percent` applies only to the part of income inside each band.
// A band runs from `from` (not counted) up to `to` (counted). `to: null` means no upper limit.
export const PAYE_BANDS: { from: number; to: number | null; percent: number }[] = [
  { from: 0, to: 335_000, percent: 0 }, // 0 to 335,000 is nil
  { from: 335_000, to: 410_000, percent: 20 }, // 335,001 to 410,000
  { from: 410_000, to: 485_000, percent: 25 }, // 410,001 to 485,000
  { from: 485_000, to: 10_000_000, percent: 30 }, // 485,001 to 10,000,000
  { from: 10_000_000, to: null, percent: 40 }, // above 10,000,000 (30% plus an extra 10%)
];

// Local service tax is set by each local government. The default is nil; the school confirms the amount with its council.
// The school enters each staff member's monthly amount on their salary record.
export const DEFAULT_LOCAL_SERVICE_TAX = 0;

// Largest amount accepted for one money field. Keeps every sum inside a Postgres int column.
export const MAX_MONEY = 50_000_000;

// floor(amount * percent / 100), in whole shillings.
export function percentOf(amount: number, percent: number): number {
  return Math.floor((amount * percent) / 100);
}

// PAYE on a monthly taxable income, using the progressive bands above.
export function payeOn(taxable: number): number {
  let tax = 0;
  for (const band of PAYE_BANDS) {
    if (taxable <= band.from) break;
    const top = band.to === null ? taxable : Math.min(taxable, band.to);
    tax += percentOf(top - band.from, band.percent);
  }
  return tax;
}

export interface AllowanceLine {
  name: string;
  amount: number;
}

export interface PayslipInput {
  basicPay: number;
  allowances: AllowanceLine[];
  localServiceTax: number;
}

export interface PayslipFigures {
  basicPay: number;
  allowancesTotal: number;
  gross: number;
  nssfEmployee: number;
  nssfEmployer: number;
  taxableIncome: number;
  paye: number;
  localServiceTax: number;
  deductions: number;
  netPay: number;
}

// Gross = basic + allowances. Net = gross minus employee deductions (NSSF, PAYE, local service tax).
// The employer's NSSF is reported for the school's cost and is not deducted from pay.
export function computePayslip(input: PayslipInput): PayslipFigures {
  const allowancesTotal = input.allowances.reduce((sum, a) => sum + a.amount, 0);
  const gross = input.basicPay + allowancesTotal;
  const nssfEmployee = percentOf(gross, NSSF_EMPLOYEE_PERCENT);
  const nssfEmployer = percentOf(gross, NSSF_EMPLOYER_PERCENT);
  const taxableIncome = NSSF_DEDUCTIBLE_BEFORE_PAYE ? gross - nssfEmployee : gross;
  const paye = payeOn(taxableIncome);
  const localServiceTax = input.localServiceTax;
  const deductions = nssfEmployee + paye + localServiceTax;
  return {
    basicPay: input.basicPay,
    allowancesTotal,
    gross,
    nssfEmployee,
    nssfEmployer,
    taxableIncome,
    paye,
    localServiceTax,
    deductions,
    netPay: gross - deductions,
  };
}

// A month as YYYY-MM. Returns its first and last day, for matching employment dates.
export function periodBounds(period: string): { first: string; last: string } {
  const [year, month] = period.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, '0');
  return { first: `${year}-${mm}-01`, last: `${year}-${mm}-${String(lastDay).padStart(2, '0')}` };
}
