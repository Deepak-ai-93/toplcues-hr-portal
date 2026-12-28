import assert from 'node:assert/strict';
import test from 'node:test';
import { computeLiveSalaryEstimate } from './liveSalaryCalculator';
import { DEFAULT_PAYROLL_RULES } from './payrollCalculator';
import type { ExpenseClaim, LeaveRequest, PayrollRecord } from '../types';

const staff = { id: 's1', monthlySalary: 31000 }; // 31 days in Dec -> 1000/day

function makeLeave(partial: Partial<LeaveRequest>): LeaveRequest {
  return {
    id: partial.id ?? 'l1',
    staffId: 's1',
    leaveType: partial.leaveType ?? 'CL',
    startDate: partial.startDate ?? '2026-12-05',
    endDate: partial.endDate ?? '2026-12-05',
    days: partial.days ?? 1,
    leaveMonth: '2026-12',
    reason: 'Personal',
    status: partial.status ?? 'APPROVED',
    appliedByEmail: 'staff@topclues.in',
    appliedOnBehalf: false,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  };
}

function makeExpense(partial: Partial<ExpenseClaim>): ExpenseClaim {
  return {
    id: partial.id ?? 'e1',
    staffId: 's1',
    claimType: partial.claimType ?? 'PETROL_FUEL',
    expenseDate: partial.expenseDate ?? '2026-12-04',
    amount: partial.amount ?? 300,
    description: 'Trip',
    status: partial.status ?? 'APPROVED',
    createdBy: 'staff@topclues.in',
    createdAt: '2026-12-04T00:00:00Z',
    updatedAt: '2026-12-04T00:00:00Z',
  };
}

test('computeLiveSalaryEstimate returns base salary when no leaves or additions exist', () => {
  const res = computeLiveSalaryEstimate({
    staffProfile: staff,
    month: '2026-12',
    rules: DEFAULT_PAYROLL_RULES,
  });
  assert.equal(res.status, 'LIVE_ESTIMATE');
  assert.equal(res.breakdown.netSalary, 31000);
  assert.equal(res.estimatedTotalPayout, 31000);
});

test('computeLiveSalaryEstimate handles 1 CL free, 0.5 half-day LWP, and pending toggle', () => {
  const leaves: LeaveRequest[] = [
    makeLeave({ id: 'l1', leaveType: 'CL', days: 1, status: 'APPROVED' }),
    makeLeave({ id: 'l2', leaveType: 'LWP', days: 0.5, status: 'PENDING' }),
  ];

  const withoutPending = computeLiveSalaryEstimate({
    staffProfile: staff,
    month: '2026-12',
    rules: DEFAULT_PAYROLL_RULES,
    leaveRequests: leaves,
    includePendingLeaves: false,
  });
  assert.equal(withoutPending.estimatedTotalPayout, 31000);

  const withPending = computeLiveSalaryEstimate({
    staffProfile: staff,
    month: '2026-12',
    rules: DEFAULT_PAYROLL_RULES,
    leaveRequests: leaves,
    includePendingLeaves: true,
  });
  assert.equal(withPending.breakdown.lwpDeduction, 500);
  assert.equal(withPending.estimatedTotalPayout, 30500);
});

test('computeLiveSalaryEstimate combines OT, outstation, night stay, and approved expenses', () => {
  const expenses: ExpenseClaim[] = [
    makeExpense({ id: 'e1', amount: 300, status: 'APPROVED' }),
    makeExpense({ id: 'e2', amount: 500, status: 'PENDING' }),
  ];

  const res = computeLiveSalaryEstimate({
    staffProfile: staff,
    month: '2026-12',
    rules: DEFAULT_PAYROLL_RULES,
    expenseClaims: expenses,
    simulation: {
      extraHours: 4, // 4 * 100 = 400
      outdoorWorkingDays: 1, // 1 * 250 = 250
      outstationNightStayDays: 1, // 1 * 500 = 500
    },
  });

  assert.equal(res.breakdown.grossAdditions, 1150);
  assert.equal(res.approvedExpensesTotal, 300);
  assert.equal(res.estimatedTotalPayout, 31000 + 1150 + 300);
});

test('computeLiveSalaryEstimate keeps extraPayment and avoids double-counting approved claims on draft payroll', () => {
  const draftRecord = {
    id: 's1',
    periodId: '2026-12',
    staffId: 's1',
    employeeCode: 'EMP-1',
    fullName: 'Test Staff',
    department: 'Ops',
    designation: 'Exec',
    dateOfJoining: '2025-01-01',
    monthlySalary: 31000,
    lwpDays: 0,
    clDays: 0,
    elCount: 0,
    lateCount: 0,
    extraBreakHours: 0,
    earlyLeaveHours: 0,
    extraPayment: 70,
    extraHours: 2,
    extraHoursClaim: 0,
    holidayWorkingDays: 0,
    outdoorWorkingDays: 0,
    outstationNightStayDays: 0,
    outdoorClaim: 0,
    holidayWorkingHours: 0,
    expenseClaimsTotal: 820,
    payrollDays: 31,
    perDaySalary: 1000,
    lwpDeduction: 0,
    allowedELWithinCL: 0,
    excessCLDays: 0,
    excessCLDeduction: 0,
    extraELCount: 0,
    extraELDeduction: 0,
    chargeableLateDays: 0,
    lateDeduction: 0,
    extraBreakDeduction: 0,
    earlyLeaveDeduction: 0,
    extraHoursPayment: 200,
    holidayDayPayment: 0,
    outdoorPayment: 0,
    outstationNightStayPayment: 0,
    holidayHourlyPayment: 0,
    grossAdditions: 1090,
    grossEarnings: 32090,
    totalDeductions: 0,
    netSalary: 32090,
    slipVersion: 1,
    slipStatus: 'NotGenerated',
    emailStatus: 'NotSent',
    termsVersionId: 'terms-v1.0',
    ruleVersionId: 'rules-v1.0',
    updatedAt: '2026-12-28T00:00:00Z',
  } as PayrollRecord;

  const claims: ExpenseClaim[] = [
    makeExpense({ id: 'c1', claimType: 'OTHER_EXPENSE', amount: 820, status: 'APPROVED' }),
  ];

  const res = computeLiveSalaryEstimate({
    staffProfile: staff,
    month: '2026-12',
    rules: DEFAULT_PAYROLL_RULES,
    payrollRecord: draftRecord,
    expenseClaims: claims,
  });

  assert.equal(res.status, 'DRAFT_PAYROLL');
  assert.equal(res.inputs.extraPayment, 70);
  assert.equal(res.approvedExpensesTotal, 820);
  assert.equal(res.breakdown.grossAdditions, 1090); // 70 + 200 + 820 (no double count!)
  assert.equal(res.estimatedTotalPayout, 32090);
});

test('computeLiveSalaryEstimate picks up newly approved reimbursement when draft expenseClaimsTotal is stale', () => {
  const staleDraft = {
    id: 's1',
    periodId: '2026-12',
    staffId: 's1',
    employeeCode: 'EMP-1',
    fullName: 'Test Staff',
    department: 'Ops',
    designation: 'Exec',
    dateOfJoining: '2025-01-01',
    monthlySalary: 31000,
    lwpDays: 0,
    clDays: 0,
    elCount: 0,
    lateCount: 0,
    extraBreakHours: 0,
    earlyLeaveHours: 0,
    extraPayment: 80,
    extraHours: 0,
    extraHoursClaim: 0,
    holidayWorkingDays: 0,
    outdoorWorkingDays: 0,
    outstationNightStayDays: 0,
    outdoorClaim: 0,
    holidayWorkingHours: 0,
    expenseClaimsTotal: 0,
    payrollDays: 31,
    perDaySalary: 1000,
    lwpDeduction: 0,
    allowedELWithinCL: 0,
    excessCLDays: 0,
    excessCLDeduction: 0,
    extraELCount: 0,
    extraELDeduction: 0,
    chargeableLateDays: 0,
    lateDeduction: 0,
    extraBreakDeduction: 0,
    earlyLeaveDeduction: 0,
    extraHoursPayment: 0,
    holidayDayPayment: 0,
    outdoorPayment: 0,
    outstationNightStayPayment: 0,
    holidayHourlyPayment: 0,
    grossAdditions: 80,
    grossEarnings: 31080,
    totalDeductions: 0,
    netSalary: 31080,
    slipVersion: 1,
    slipStatus: 'NotGenerated',
    emailStatus: 'NotSent',
    termsVersionId: 'terms-v1.0',
    ruleVersionId: 'rules-v1.0',
    updatedAt: '2026-12-28T00:00:00Z',
  } as PayrollRecord;

  const claims: ExpenseClaim[] = [
    makeExpense({ id: 'c1', claimType: 'PETROL_FUEL', amount: 500, status: 'APPROVED' }),
  ];

  const res = computeLiveSalaryEstimate({
    staffProfile: staff,
    month: '2026-12',
    rules: DEFAULT_PAYROLL_RULES,
    payrollRecord: staleDraft,
    expenseClaims: claims,
  });

  assert.equal(res.approvedExpensesTotal, 500);
  assert.equal(res.breakdown.grossAdditions, 580);
  assert.equal(res.estimatedTotalPayout, 31580);
});
