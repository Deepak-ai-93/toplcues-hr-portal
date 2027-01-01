/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  PayrollCalculationBreakdown,
  PayrollInputFields,
  PayrollRuleConfig,
  SalaryHistoryEntry,
  SalarySegment,
} from '../types';

/**
 * Standard rounding to 2 decimal places (paise precision)
 * Round half up: Math.round((n + Number.EPSILON) * 100) / 100
 */
export function roundToPaise(amount: number): number {
  if (isNaN(amount) || !isFinite(amount)) return 0;
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

/**
 * Default rule parameters as prescribed in specification
 */
export const DEFAULT_PAYROLL_RULES: PayrollRuleConfig = {
  id: 'rules-v1.0',
  versionNumber: '1.0',
  clAllowedPerMonth: 1,
  elAllowedWithinCL: 1,
  excessELMultiplier: 1.5,
  lateAllowedGrace: 2,
  latesPerDeductionBlock: 2,
  latePenaltyDaysPerPair: 0.5,
  extraBreakRatePerHour: 50,
  earlyLeaveRatePerHour: 50,
  extraHoursRatePerHour: 100,
  holidayWorkingDayMultiplier: 1.5,
  outdoorWorkRatePerDay: 250,
  outstationNightStayRate: 500,
  lateGraceMinutes: 10,
  holidayHourlyRate: 150,
  status: 'Active',
  effectiveFrom: '2026-04-01',
  updatedBy: 'ceo@topclues.in',
  updatedAt: new Date().toISOString(),
};

function finiteOr(value: unknown, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Computes prorated monthly salary when mid-month salary segments are provided.
 */
export function resolveEffectiveMonthlySalary(
  inputs: Pick<PayrollInputFields, 'monthlySalary' | 'salarySegments'>,
  safePayrollDays: number
): number {
  const segments = inputs.salarySegments;
  if (!Array.isArray(segments) || segments.length === 0) {
    return Math.max(0, finiteOr(inputs.monthlySalary, 0));
  }
  const valid = segments.filter((seg) => finiteOr(seg.days, 0) > 0);
  if (valid.length === 0) {
    return Math.max(0, finiteOr(inputs.monthlySalary, 0));
  }
  const weightedSum = valid.reduce(
    (sum, seg) => sum + Math.max(0, finiteOr(seg.monthlySalary, 0)) * Math.max(0, finiteOr(seg.days, 0)),
    0
  );
  return roundToPaise(weightedSum / safePayrollDays);
}

/**
 * Derives day-weighted salary segments for a given YYYY-MM period from salary_history entries.
 */
export function buildPeriodSalarySegments(
  history: SalaryHistoryEntry[],
  periodId: string,
  daysInMonth: number,
  fallbackSalary: number
): SalarySegment[] {
  if (!history || history.length === 0) {
    return [{ monthlySalary: fallbackSalary, days: daysInMonth }];
  }
  const monthStart = `${periodId}-01`;
  const monthEnd = `${periodId}-${String(daysInMonth).padStart(2, '0')}`;
  const DAY_MS = 86_400_000;
  const startMs = Date.parse(`${monthStart}T00:00:00Z`);
  const endMs = Date.parse(`${monthEnd}T00:00:00Z`);

  const sorted = [...history].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  const segments: SalarySegment[] = [];

  for (const entry of sorted) {
    const effFromMs = Date.parse(`${entry.effectiveFrom.slice(0, 10)}T00:00:00Z`);
    const effToMs = entry.effectiveTo
      ? Date.parse(`${entry.effectiveTo.slice(0, 10)}T00:00:00Z`)
      : endMs;
    const overlapStart = Math.max(startMs, Number.isFinite(effFromMs) ? effFromMs : startMs);
    const overlapEnd = Math.min(endMs, Number.isFinite(effToMs) ? effToMs : endMs);
    if (overlapEnd >= overlapStart) {
      const days = Math.floor((overlapEnd - overlapStart) / DAY_MS) + 1;
      if (days > 0) {
        segments.push({ monthlySalary: entry.monthlySalary, days });
      }
    }
  }

  return segments.length > 0 ? segments : [{ monthlySalary: fallbackSalary, days: daysInMonth }];
}

/**
 * Deterministic payroll calculation service
 */
export function calculatePayroll(
  inputs: PayrollInputFields,
  payrollDays: number,
  rules: PayrollRuleConfig = DEFAULT_PAYROLL_RULES
): PayrollCalculationBreakdown {
  const clAllowedPerMonth = Math.max(0, finiteOr(rules?.clAllowedPerMonth, DEFAULT_PAYROLL_RULES.clAllowedPerMonth));
  const elAllowedWithinCL = Math.max(0, finiteOr(rules?.elAllowedWithinCL, DEFAULT_PAYROLL_RULES.elAllowedWithinCL));
  const excessELMultiplier = Math.max(0, finiteOr(rules?.excessELMultiplier, DEFAULT_PAYROLL_RULES.excessELMultiplier));
  const lateAllowedGrace = Math.max(0, finiteOr(rules?.lateAllowedGrace, DEFAULT_PAYROLL_RULES.lateAllowedGrace));
  const latesPerBlock = Math.max(1, finiteOr(rules?.latesPerDeductionBlock, DEFAULT_PAYROLL_RULES.latesPerDeductionBlock));
  const latePenaltyDaysPerPair = Math.max(0, finiteOr(rules?.latePenaltyDaysPerPair, DEFAULT_PAYROLL_RULES.latePenaltyDaysPerPair));
  const extraBreakRatePerHour = Math.max(0, finiteOr(rules?.extraBreakRatePerHour, DEFAULT_PAYROLL_RULES.extraBreakRatePerHour));
  const earlyLeaveRatePerHour = Math.max(0, finiteOr(rules?.earlyLeaveRatePerHour, DEFAULT_PAYROLL_RULES.earlyLeaveRatePerHour));
  const extraHoursRatePerHour = Math.max(0, finiteOr(rules?.extraHoursRatePerHour, DEFAULT_PAYROLL_RULES.extraHoursRatePerHour));
  const holidayWorkingDayMultiplier = Math.max(0, finiteOr(rules?.holidayWorkingDayMultiplier, DEFAULT_PAYROLL_RULES.holidayWorkingDayMultiplier));
  const outdoorWorkRatePerDay = Math.max(0, finiteOr(rules?.outdoorWorkRatePerDay, DEFAULT_PAYROLL_RULES.outdoorWorkRatePerDay));
  const outstationNightStayRate = Math.max(0, finiteOr(rules?.outstationNightStayRate, DEFAULT_PAYROLL_RULES.outstationNightStayRate ?? 500));
  const holidayHourlyRate = Math.max(0, finiteOr(rules?.holidayHourlyRate, DEFAULT_PAYROLL_RULES.holidayHourlyRate));

  const safePayrollDays = Math.max(1, finiteOr(payrollDays, 30));
  const monthlySalary = resolveEffectiveMonthlySalary(inputs, safePayrollDays);

  // Per day salary
  const perDaySalary = roundToPaise(monthlySalary / safePayrollDays);

  // LWP deduction
  const lwpDays = Math.max(0, finiteOr(inputs.lwpDays, 0));
  const lwpDeduction = roundToPaise(perDaySalary * lwpDays);

  // CL and EL calculation
  const clDays = Math.max(0, finiteOr(inputs.clDays, 0));
  const elCount = Math.max(0, finiteOr(inputs.elCount, 0));

  // CL and EL have independent monthly quotas (CL = clAllowedPerMonth, EL = elAllowedWithinCL).
  // e.g. 1 EL + 1 CL in the same month results in 0 excess deduction.
  const allowedELWithinCL = Math.min(elCount, elAllowedWithinCL);
  const excessCLDays = Math.max(0, clDays - clAllowedPerMonth);
  const excessCLDeduction = roundToPaise(perDaySalary * excessCLDays);

  // Extra EL beyond monthly EL allowance deducts excessELMultiplier days of per-day salary each
  const extraELCount = Math.max(0, elCount - elAllowedWithinCL);
  const extraELDeduction = roundToPaise(perDaySalary * extraELCount * excessELMultiplier);

  // Late calculation: late allowance is forgiven, then every complete block
  // beyond it deducts the configured number of day salaries.
  const lateCount = Math.max(0, finiteOr(inputs.lateCount, 0));
  const chargeableLateDays =
    Math.floor(Math.max(0, lateCount - lateAllowedGrace) / latesPerBlock) * latePenaltyDaysPerPair;
  const lateDeduction = roundToPaise(perDaySalary * chargeableLateDays);

  // Extra break & Early leave
  const extraBreakHours = Math.max(0, finiteOr(inputs.extraBreakHours, 0));
  const extraBreakDeduction = roundToPaise(extraBreakHours * extraBreakRatePerHour);

  const earlyLeaveHours = Math.max(0, finiteOr(inputs.earlyLeaveHours, 0));
  const earlyLeaveDeduction = roundToPaise(earlyLeaveHours * earlyLeaveRatePerHour);

  // Additions
  const extraPayment = Math.max(0, finiteOr(inputs.extraPayment, 0));
  const extraHours = Math.max(0, finiteOr(inputs.extraHours, 0));
  const extraHoursPayment = roundToPaise(extraHours * extraHoursRatePerHour);
  const extraHoursClaim = Math.max(0, finiteOr(inputs.extraHoursClaim, 0));

  const holidayWorkingDays = Math.max(0, finiteOr(inputs.holidayWorkingDays, 0));
  const holidayDayPayment = roundToPaise(holidayWorkingDays * perDaySalary * holidayWorkingDayMultiplier);

  const outdoorWorkingDays = Math.max(0, finiteOr(inputs.outdoorWorkingDays, 0));
  const outdoorPayment = roundToPaise(outdoorWorkingDays * outdoorWorkRatePerDay);

  const outstationNightStayDays = Math.max(0, finiteOr(inputs.outstationNightStayDays, 0));
  const outstationNightStayPayment = roundToPaise(outstationNightStayDays * outstationNightStayRate);

  const outdoorClaim = Math.max(0, finiteOr(inputs.outdoorClaim, 0));

  const holidayWorkingHours = Math.max(0, finiteOr(inputs.holidayWorkingHours, 0));
  const holidayHourlyPayment = roundToPaise(holidayWorkingHours * holidayHourlyRate);

  const expenseClaimsTotal = Math.max(0, finiteOr(inputs.expenseClaimsTotal, 0));

  const grossAdditions = roundToPaise(
    extraPayment +
    extraHoursPayment +
    extraHoursClaim +
    holidayDayPayment +
    outdoorPayment +
    outstationNightStayPayment +
    outdoorClaim +
    holidayHourlyPayment +
    expenseClaimsTotal
  );

  const grossEarnings = roundToPaise(monthlySalary + grossAdditions);

  const totalDeductions = roundToPaise(
    lwpDeduction +
    excessCLDeduction +
    extraELDeduction +
    lateDeduction +
    extraBreakDeduction +
    earlyLeaveDeduction
  );

  const netSalary = Math.max(0, roundToPaise(grossEarnings - totalDeductions));

  return {
    payrollDays: safePayrollDays,
    perDaySalary,
    lwpDeduction,
    allowedELWithinCL,
    excessCLDays,
    excessCLDeduction,
    extraELCount,
    extraELDeduction,
    chargeableLateDays,
    lateDeduction,
    extraBreakDeduction,
    earlyLeaveDeduction,
    extraHoursPayment,
    holidayDayPayment,
    outdoorPayment,
    outstationNightStayPayment,
    holidayHourlyPayment,
    grossAdditions,
    grossEarnings,
    totalDeductions,
    netSalary,
  };
}

export function computeDailyExtraBreakMinutes(
  breakTakenMinutes: number,
  allowedBreakMinutes: number
): number {
  const taken = Math.max(0, finiteOr(breakTakenMinutes, 0));
  const allowed = Math.max(0, finiteOr(allowedBreakMinutes, 0));
  return Math.max(0, roundToPaise(taken - allowed));
}

export function minutesToDecimalHours(minutes: number): number {
  const mins = Math.max(0, finiteOr(minutes, 0));
  return roundToPaise(mins / 60);
}

/**
 * Format Indian currency with ₹ symbol: e.g. ₹1,25,000.00
 */
export function formatIndianCurrency(amount: number): string {
  if (isNaN(amount) || !isFinite(amount)) return '₹0.00';
  const isNegative = amount < 0;
  const absAmount = Math.abs(amount);
  const fixed = absAmount.toFixed(2);
  const [intPart, decPart] = fixed.split('.');

  // Indian grouping: last 3 digits, then groups of 2 digits
  let lastThree = intPart.substring(intPart.length - 3);
  const otherNumbers = intPart.substring(0, intPart.length - 3);
  let formatted = '';

  if (otherNumbers !== '') {
    lastThree = ',' + lastThree;
    formatted = otherNumbers.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + lastThree;
  } else {
    formatted = lastThree;
  }

  return `${isNegative ? '-' : ''}₹${formatted}.${decPart}`;
}

/**
 * Number to Indian Words Converter for Salary Slips (Rupees ... Only)
 */
export function amountToIndianWords(amount: number): string {
  const rounded = Math.round(amount);
  if (rounded === 0) return 'Rupees Zero Only';

  const singleDigits = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
    'Seventeen', 'Eighteen', 'Nineteen'
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  function convertTwoDigits(n: number): string {
    if (n < 20) return singleDigits[n];
    const ten = Math.floor(n / 10);
    const unit = n % 10;
    return tens[ten] + (unit !== 0 ? '-' + singleDigits[unit] : '');
  }

  function convertThreeDigits(n: number): string {
    const hundred = Math.floor(n / 100);
    const remainder = n % 100;
    let str = '';
    if (hundred > 0) {
      str += singleDigits[hundred] + ' Hundred';
      if (remainder > 0) str += ' and ';
    }
    if (remainder > 0) {
      str += convertTwoDigits(remainder);
    }
    return str;
  }

  let num = rounded;
  let words = '';

  const crores = Math.floor(num / 10000000);
  num %= 10000000;
  if (crores > 0) {
    words += convertTwoDigits(crores) + ' Crore ';
  }

  const lakhs = Math.floor(num / 100000);
  num %= 100000;
  if (lakhs > 0) {
    words += convertTwoDigits(lakhs) + ' Lakh ';
  }

  const thousands = Math.floor(num / 1000);
  num %= 1000;
  if (thousands > 0) {
    words += convertTwoDigits(thousands) + ' Thousand ';
  }

  if (num > 0) {
    words += convertThreeDigits(num) + ' ';
  }

  return `Rupees ${words.trim()} Only`;
}

/**
 * Get number of days in a given YYYY-MM period
 */
export function getDaysInPeriod(periodId: string): number {
  const [yearStr, monthStr] = periodId.split('-');
  const year = parseInt(yearStr, 10);
  const month = parseInt(monthStr, 10); // 1-indexed (e.g. 7 for July)
  if (isNaN(year) || isNaN(month)) return 30;
  return new Date(year, month, 0).getDate();
}

export const FIRST_PAYROLL_PERIOD_ID = '2026-12';

const PAYROLL_MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

export interface PayrollPeriodOption {
  id: string;
  label: string;
  daysInMonth: number;
}

const PERIOD_ID_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

export function getCurrentIstPeriodId(now: Date = new Date()): string {
  return now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).slice(0, 7);
}

export interface IstMonthDateRange {
  today: string;
  firstDate: string;
  lastDate: string;
  periodId: string;
}

/**
 * Returns today's date plus the first and last calendar date of the current
 * month in Asia/Kolkata timezone (auto-updates on the 1st of every month).
 */
export function getCurrentIstMonthRange(now: Date = new Date()): IstMonthDateRange {
  const today = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const periodId = today.slice(0, 7);
  const days = getDaysInPeriod(periodId);
  return {
    today,
    firstDate: `${periodId}-01`,
    lastDate: `${periodId}-${String(days).padStart(2, '0')}`,
    periodId,
  };
}

export function isDateInCurrentIstMonth(isoDate: string, now: Date = new Date()): boolean {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return false;
  const { firstDate, lastDate } = getCurrentIstMonthRange(now);
  return isoDate >= firstDate && isoDate <= lastDate;
}

export function formatPayrollPeriodLabel(periodId: string): string {
  const match = PERIOD_ID_RE.exec(periodId);
  if (!match) return periodId;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const daysInMonth = getDaysInPeriod(periodId);
  const monthName = PAYROLL_MONTH_NAMES[month - 1] || periodId;
  return `${monthName} ${year} (${daysInMonth} Days)`;
}

function nextPeriodId(periodId: string): string {
  const match = PERIOD_ID_RE.exec(periodId);
  if (!match) return periodId;
  let year = Number(match[1]);
  let month = Number(match[2]) + 1;
  if (month > 12) {
    month = 1;
    year += 1;
  }
  return `${year}-${String(month).padStart(2, '0')}`;
}

/**
 * Builds consecutive payroll period options starting from December 2026
 * through the latest of current IST month or any existing period >= start.
 */
export function buildPayrollPeriodOptions(
  existingPeriodIds: string[] = [],
  options?: {
    startPeriodId?: string;
    currentPeriodId?: string;
    order?: 'asc' | 'desc';
  }
): PayrollPeriodOption[] {
  const startId =
    options?.startPeriodId && PERIOD_ID_RE.test(options.startPeriodId)
      ? options.startPeriodId
      : FIRST_PAYROLL_PERIOD_ID;
  const currentId =
    options?.currentPeriodId && PERIOD_ID_RE.test(options.currentPeriodId)
      ? options.currentPeriodId
      : getCurrentIstPeriodId();
  const order = options?.order ?? 'asc';

  let endId = currentId >= startId ? currentId : startId;
  for (const id of existingPeriodIds) {
    if (PERIOD_ID_RE.test(id) && id >= startId && id > endId) {
      endId = id;
    }
  }

  const ids: string[] = [];
  let cursor = startId;
  let safety = 0;
  while (cursor <= endId && safety < 240) {
    ids.push(cursor);
    cursor = nextPeriodId(cursor);
    safety += 1;
  }

  if (order === 'desc') {
    ids.reverse();
  }

  return ids.map((id) => ({
    id,
    label: formatPayrollPeriodLabel(id),
    daysInMonth: getDaysInPeriod(id),
  }));
}

/**
 * Format Date to DD/MM/YYYY in Asia/Kolkata timezone
 */
export function formatKolkataDate(dateInput: string | Date | number): string {
  if (!dateInput) return '-';
  const d = new Date(dateInput);
  if (isNaN(d.getTime())) return '-';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).format(d);
}

/**
 * Format DateTime to DD/MM/YYYY, hh:mm A in Asia/Kolkata timezone
 */
export function formatKolkataDateTime(dateInput: string | Date | number): string {
  if (!dateInput) return '-';
  const d = new Date(dateInput);
  if (isNaN(d.getTime())) return '-';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata',
  }).format(d);
}
