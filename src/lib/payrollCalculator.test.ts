/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  amountToIndianWords,
  buildPayrollPeriodOptions,
  calculatePayroll,
  computeDailyExtraBreakMinutes,
  formatIndianCurrency,
  getCurrentIstMonthRange,
  getDaysInPeriod,
  isDateInCurrentIstMonth,
  minutesToDecimalHours,
  roundToPaise
} from './payrollCalculator.ts';

test('July 2026 has exactly 31 calendar days', () => {
  assert.equal(getDaysInPeriod('2026-07'), 31);
});

test('February leap year vs non-leap year days calculation', () => {
  assert.equal(getDaysInPeriod('2024-02'), 29); // 2024 leap year
  assert.equal(getDaysInPeriod('2025-02'), 28); // 2025 non-leap year
  assert.equal(getDaysInPeriod('2028-02'), 29); // 2028 leap year
});

test('Late counts: 0, 2, 3, 4, 5, 6 tests', () => {
  const baseSalary = 31000;
  const payrollDays = 31; // perDaySalary = 1000

  // 0 late arrivals: 0 deduction
  const res0 = calculatePayroll({
    monthlySalary: baseSalary,
    lwpDays: 0,
    clDays: 0,
    elCount: 0,
    lateCount: 0,
    extraBreakHours: 0,
    earlyLeaveHours: 0,
    extraPayment: 0,
    extraHours: 0,
    holidayWorkingDays: 0,
    outdoorWorkingDays: 0,
    holidayWorkingHours: 0,
  }, payrollDays);
  assert.equal(res0.chargeableLateDays, 0);
  assert.equal(res0.lateDeduction, 0);

  // 2 late arrivals (grace allowed): 0 deduction
  const res2 = calculatePayroll({
    monthlySalary: baseSalary,
    lwpDays: 0,
    clDays: 0,
    elCount: 0,
    lateCount: 2,
    extraBreakHours: 0,
    earlyLeaveHours: 0,
    extraPayment: 0,
    extraHours: 0,
    holidayWorkingDays: 0,
    outdoorWorkingDays: 0,
    holidayWorkingHours: 0,
  }, payrollDays);
  assert.equal(res2.chargeableLateDays, 0);
  assert.equal(res2.lateDeduction, 0);

  // 3 late arrivals: max(0, 3-2) = 1. floor(1/2) = 0. Chargeable = 0
  const res3 = calculatePayroll({
    monthlySalary: baseSalary,
    lwpDays: 0,
    clDays: 0,
    elCount: 0,
    lateCount: 3,
    extraBreakHours: 0,
    earlyLeaveHours: 0,
    extraPayment: 0,
    extraHours: 0,
    holidayWorkingDays: 0,
    outdoorWorkingDays: 0,
    holidayWorkingHours: 0,
  }, payrollDays);
  assert.equal(res3.chargeableLateDays, 0);
  assert.equal(res3.lateDeduction, 0);

  // 4 late arrivals: max(0, 4-2) = 2. floor(2/2) = 1. Chargeable = 0.5 day
  const res4 = calculatePayroll({
    monthlySalary: baseSalary,
    lwpDays: 0,
    clDays: 0,
    elCount: 0,
    lateCount: 4,
    extraBreakHours: 0,
    earlyLeaveHours: 0,
    extraPayment: 0,
    extraHours: 0,
    holidayWorkingDays: 0,
    outdoorWorkingDays: 0,
    holidayWorkingHours: 0,
  }, payrollDays);
  assert.equal(res4.chargeableLateDays, 0.5);
  assert.equal(res4.lateDeduction, 500);

  // 5 late arrivals: max(0, 5-2) = 3. floor(3/2) = 1. Chargeable = 0.5 day
  const res5 = calculatePayroll({
    monthlySalary: baseSalary,
    lwpDays: 0,
    clDays: 0,
    elCount: 0,
    lateCount: 5,
    extraBreakHours: 0,
    earlyLeaveHours: 0,
    extraPayment: 0,
    extraHours: 0,
    holidayWorkingDays: 0,
    outdoorWorkingDays: 0,
    holidayWorkingHours: 0,
  }, payrollDays);
  assert.equal(res5.chargeableLateDays, 0.5);
  assert.equal(res5.lateDeduction, 500);

  // 6 late arrivals: max(0, 6-2) = 4. floor(4/2) = 2. Chargeable = 1.0 day
  const res6 = calculatePayroll({
    monthlySalary: baseSalary,
    lwpDays: 0,
    clDays: 0,
    elCount: 0,
    lateCount: 6,
    extraBreakHours: 0,
    earlyLeaveHours: 0,
    extraPayment: 0,
    extraHours: 0,
    holidayWorkingDays: 0,
    outdoorWorkingDays: 0,
    holidayWorkingHours: 0,
  }, payrollDays);
  assert.equal(res6.chargeableLateDays, 1.0);
  assert.equal(res6.lateDeduction, 1000);
});

test('CL and EL Combinations', () => {
  const baseSalary = 31000;
  const payrollDays = 31; // perDaySalary = 1000

  // Combo 1: CL 1 + EL 0 (within 1 CL/month policy)
  const c1 = calculatePayroll({
    monthlySalary: baseSalary,
    lwpDays: 0,
    clDays: 1,
    elCount: 0,
    lateCount: 0,
    extraBreakHours: 0,
    earlyLeaveHours: 0,
    extraPayment: 0,
    extraHours: 0,
    holidayWorkingDays: 0,
    outdoorWorkingDays: 0,
    holidayWorkingHours: 0,
  }, payrollDays);
  assert.equal(c1.excessCLDays, 0);
  assert.equal(c1.excessCLDeduction, 0);
  assert.equal(c1.extraELCount, 0);
  assert.equal(c1.extraELDeduction, 0);

  // Combo 2: CL 1 + EL 1 (independent quotas -> 0 excess CL, 0 extra EL)
  const c2 = calculatePayroll({
    monthlySalary: baseSalary,
    lwpDays: 0,
    clDays: 1,
    elCount: 1,
    lateCount: 0,
    extraBreakHours: 0,
    earlyLeaveHours: 0,
    extraPayment: 0,
    extraHours: 0,
    holidayWorkingDays: 0,
    outdoorWorkingDays: 0,
    holidayWorkingHours: 0,
  }, payrollDays);
  assert.equal(c2.excessCLDays, 0);
  assert.equal(c2.excessCLDeduction, 0);
  assert.equal(c2.extraELCount, 0);
  assert.equal(c2.extraELDeduction, 0);

  // Combo 3: CL 2 + EL 1 (2 - 1 = 1 excess CL day; EL within quota)
  const c3 = calculatePayroll({
    monthlySalary: baseSalary,
    lwpDays: 0,
    clDays: 2,
    elCount: 1,
    lateCount: 0,
    extraBreakHours: 0,
    earlyLeaveHours: 0,
    extraPayment: 0,
    extraHours: 0,
    holidayWorkingDays: 0,
    outdoorWorkingDays: 0,
    holidayWorkingHours: 0,
  }, payrollDays);
  assert.equal(c3.excessCLDays, 1);
  assert.equal(c3.excessCLDeduction, 1000);
  assert.equal(c3.extraELCount, 0);
  assert.equal(c3.extraELDeduction, 0);

  // Combo 4: CL 2 + EL 2 (excess CL = 1, extra EL = 1 @ 1.5x)
  const c4 = calculatePayroll({
    monthlySalary: baseSalary,
    lwpDays: 0,
    clDays: 2,
    elCount: 2,
    lateCount: 0,
    extraBreakHours: 0,
    earlyLeaveHours: 0,
    extraPayment: 0,
    extraHours: 0,
    holidayWorkingDays: 0,
    outdoorWorkingDays: 0,
    holidayWorkingHours: 0,
  }, payrollDays);
  assert.equal(c4.excessCLDays, 1);
  assert.equal(c4.excessCLDeduction, 1000);
  assert.equal(c4.extraELCount, 1);
  assert.equal(c4.extraELDeduction, 1500);
});

test('Decimal hours & addition calculations', () => {
  const baseSalary = 30000;
  const payrollDays = 30; // perDaySalary = 1000

  const res = calculatePayroll({
    monthlySalary: baseSalary,
    lwpDays: 1, // 1000
    clDays: 0,
    elCount: 0,
    lateCount: 0,
    extraBreakHours: 2.5, // 2.5 * 50 = 125
    earlyLeaveHours: 1.5, // 1.5 * 50 = 75
    extraPayment: 500, // 500
    extraHours: 4.5, // 4.5 * 100 = 450
    holidayWorkingDays: 1, // 1 * 1000 * 1.5 = 1500
    outdoorWorkingDays: 2, // 2 * 250 = 500
    outstationNightStayDays: 1, // 1 * 500 = 500
    holidayWorkingHours: 3, // 3 * 150 = 450
  }, payrollDays);

  assert.equal(res.perDaySalary, 1000);
  assert.equal(res.lwpDeduction, 1000);
  assert.equal(res.extraBreakDeduction, 125);
  assert.equal(res.earlyLeaveDeduction, 75);
  assert.equal(res.totalDeductions, 1200);

  // Gross Additions = 500 + 450 + 1500 + 500 + 500 + 450 = 3900
  assert.equal(res.grossAdditions, 3900);
  assert.equal(res.grossEarnings, 33900);
  assert.equal(res.netSalary, 32700);
});

test('Extra hours claim and outdoor claim add cleanly to net salary', () => {
  const res = calculatePayroll({
    monthlySalary: 30000,
    lwpDays: 0,
    clDays: 0,
    elCount: 0,
    lateCount: 0,
    extraBreakHours: 0,
    earlyLeaveHours: 0,
    extraPayment: 0,
    extraHours: 2, // 2 * 100 = 200
    extraHoursClaim: 350, // 350
    holidayWorkingDays: 0,
    outdoorWorkingDays: 1, // 1 * 250 = 250
    outstationNightStayDays: 1, // 1 * 500 = 500
    outdoorClaim: 400, // 400
    holidayWorkingHours: 0,
  }, 30);

  assert.equal(res.extraHoursPayment, 200);
  assert.equal(res.outdoorPayment, 250);
  assert.equal(res.outstationNightStayPayment, 500);
  // Gross Additions = 200 + 350 + 250 + 500 + 400 = 1700
  assert.equal(res.grossAdditions, 1700);
  assert.equal(res.grossEarnings, 31700);
  assert.equal(res.netSalary, 31700);
});

test('Zero salary and edge case handling', () => {
  const res = calculatePayroll({
    monthlySalary: 0,
    lwpDays: 2,
    clDays: 3,
    elCount: 2,
    lateCount: 4,
    extraBreakHours: 10,
    earlyLeaveHours: 5,
    extraPayment: 0,
    extraHours: 0,
    holidayWorkingDays: 0,
    outdoorWorkingDays: 0,
    holidayWorkingHours: 0,
  }, 30);

  assert.equal(res.perDaySalary, 0);
  assert.equal(res.grossEarnings, 0);
  assert.equal(res.netSalary, 0); // Net salary never negative
});

test('Indian currency formatting', () => {
  assert.equal(formatIndianCurrency(125000), '₹1,25,000.00');
  assert.equal(formatIndianCurrency(34500.5), '₹34,500.50');
  assert.equal(formatIndianCurrency(10000000), '₹1,00,00,000.00');
});

test('Number to Indian words converter', () => {
  assert.equal(amountToIndianWords(45200), 'Rupees Forty-Five Thousand Two Hundred Only');
  assert.equal(amountToIndianWords(125000), 'Rupees One Lakh Twenty-Five Thousand Only');
  assert.equal(amountToIndianWords(0), 'Rupees Zero Only');
});

test('Raj dummy employee salary calculation (July 2026 - 31 days)', () => {
  const baseSalary = 31000;
  const payrollDays = 31; // perDaySalary = 1000

  const res = calculatePayroll({
    monthlySalary: baseSalary,
    lwpDays: 4,
    clDays: 4,
    elCount: 2,
    lateCount: 0,
    extraBreakHours: 0,
    earlyLeaveHours: 14,
    extraPayment: 0,
    extraHours: 8,
    holidayWorkingDays: 1,
    outdoorWorkingDays: 0.5,
    holidayWorkingHours: 0.5,
  }, payrollDays);

  assert.equal(res.perDaySalary, 1000);
  assert.equal(res.lwpDeduction, 4000);
  assert.equal(res.allowedELWithinCL, 1);
  assert.equal(res.excessCLDays, 3);
  assert.equal(res.excessCLDeduction, 3000);
  assert.equal(res.extraELCount, 1);
  assert.equal(res.extraELDeduction, 1500);
  assert.equal(res.lateDeduction, 0);
  assert.equal(res.extraBreakDeduction, 0);
  assert.equal(res.earlyLeaveDeduction, 700);
  assert.equal(res.totalDeductions, 9200);

  assert.equal(res.extraHoursPayment, 800);
  assert.equal(res.holidayDayPayment, 1500);
  assert.equal(res.outdoorPayment, 125);
  assert.equal(res.holidayHourlyPayment, 75);
  assert.equal(res.grossAdditions, 2500);
  assert.equal(res.grossEarnings, 33500);
  assert.equal(res.netSalary, 24300);
});

test('Mid-month salary proration across two salary segments', () => {
  // 15 days at ₹20,000 + 16 days at ₹31,000 in 31-day month
  // Weighted = (20000 * 15 + 31000 * 16) / 31 = (300000 + 496000) / 31 = 796000 / 31 = 25677.42
  const res = calculatePayroll(
    {
      monthlySalary: 31000,
      salarySegments: [
        { monthlySalary: 20000, days: 15 },
        { monthlySalary: 31000, days: 16 },
      ],
      lwpDays: 0,
      clDays: 0,
      elCount: 0,
      lateCount: 0,
      extraBreakHours: 0,
      earlyLeaveHours: 0,
      extraPayment: 0,
      extraHours: 0,
      holidayWorkingDays: 0,
      outdoorWorkingDays: 0,
      holidayWorkingHours: 0,
    },
    31
  );

  assert.equal(res.grossEarnings, 25677.42);
  assert.equal(res.netSalary, 25677.42);
});

test('Break timing minute-to-decimal-hour conversion and ₹50/hr deduction', () => {
  // Deepak allowed 45 min, takes 55 min -> 10 min extra -> 0.17 hrs
  const extraMin = computeDailyExtraBreakMinutes(55, 45);
  assert.equal(extraMin, 10);
  assert.equal(minutesToDecimalHours(extraMin), 0.17);

  // Within allowed break -> 0 extra
  assert.equal(computeDailyExtraBreakMinutes(40, 45), 0);

  // 30 extra min -> 0.5 hrs (₹25 deduction), 40 extra min -> 0.67 hrs (₹33.50 deduction)
  assert.equal(minutesToDecimalHours(30), 0.5);
  assert.equal(minutesToDecimalHours(40), 0.67);

  const halfHr = calculatePayroll(
    {
      monthlySalary: 30000,
      lwpDays: 0,
      clDays: 0,
      elCount: 0,
      lateCount: 0,
      extraBreakHours: 0.5,
      earlyLeaveHours: 0,
      extraPayment: 0,
      extraHours: 0,
      holidayWorkingDays: 0,
      outdoorWorkingDays: 0,
      holidayWorkingHours: 0,
    },
    30
  );
  assert.equal(halfHr.extraBreakDeduction, 25);

  const fortyMin = calculatePayroll(
    {
      monthlySalary: 30000,
      lwpDays: 0,
      clDays: 0,
      elCount: 0,
      lateCount: 0,
      extraBreakHours: 0.67,
      earlyLeaveHours: 0,
      extraPayment: 0,
      extraHours: 0,
      holidayWorkingDays: 0,
      outdoorWorkingDays: 0,
      holidayWorkingHours: 0,
    },
    30
  );
  assert.equal(fortyMin.extraBreakDeduction, 33.5);
});

test('buildPayrollPeriodOptions starts from December 2026 and rolls forward across years', () => {
  const jan2027 = buildPayrollPeriodOptions(['2026-07', '2026-11', '2026-12', '2027-01'], {
    currentPeriodId: '2027-01',
    order: 'asc',
  });
  assert.deepEqual(jan2027, [
    { id: '2026-12', label: 'December 2026 (31 Days)', daysInMonth: 31 },
    { id: '2027-01', label: 'January 2027 (31 Days)', daysInMonth: 31 },
  ]);

  const withFuture = buildPayrollPeriodOptions(['2026-07', '2027-03'], {
    currentPeriodId: '2027-01',
    order: 'asc',
  });
  assert.deepEqual(
    withFuture.map((p) => p.label),
    [
      'December 2026 (31 Days)',
      'January 2027 (31 Days)',
      'February 2027 (28 Days)',
      'March 2027 (31 Days)',
    ]
  );

  const leapFeb = buildPayrollPeriodOptions([], {
    startPeriodId: '2028-01',
    currentPeriodId: '2028-02',
    order: 'asc',
  });
  assert.equal(leapFeb[1]?.label, 'February 2028 (29 Days)');
});

test('getCurrentIstMonthRange and isDateInCurrentIstMonth enforce current IST month', () => {
  const janNow = new Date('2027-01-15T10:00:00+05:30');
  assert.deepEqual(getCurrentIstMonthRange(janNow), {
    today: '2027-01-15',
    firstDate: '2027-01-01',
    lastDate: '2027-01-31',
    periodId: '2027-01',
  });
  assert.equal(isDateInCurrentIstMonth('2026-12-31', janNow), false);
  assert.equal(isDateInCurrentIstMonth('2027-01-01', janNow), true);
  assert.equal(isDateInCurrentIstMonth('2027-01-31', janNow), true);
  assert.equal(isDateInCurrentIstMonth('2027-02-01', janNow), false);

  // Automatic rollover on UTC 2027-01-31T20:00:00Z = IST 2027-02-01T01:30:00+05:30
  const febRollover = new Date('2027-01-31T20:00:00Z');
  assert.deepEqual(getCurrentIstMonthRange(febRollover), {
    today: '2027-02-01',
    firstDate: '2027-02-01',
    lastDate: '2027-02-28',
    periodId: '2027-02',
  });
});

