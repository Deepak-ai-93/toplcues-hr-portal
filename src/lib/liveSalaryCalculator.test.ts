import assert from 'node:assert/strict';
import test from 'node:test';
import { computeLiveSalaryEstimate } from './liveSalaryCalculator';
import { DEFAULT_PAYROLL_RULES } from './payrollCalculator';
import type { ExpenseClaim, LeaveRequest } from '../types';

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
