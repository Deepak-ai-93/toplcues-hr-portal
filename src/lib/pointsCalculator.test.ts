import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_POINT_CONFIG, previewPayrollPoints, summarizeStaffPoints } from './pointsCalculator';
import type { StaffPoint } from '../types';

test('previewPayrollPoints computes positive and negative points accurately', () => {
  const result = previewPayrollPoints(
    {
      extraHours: 3,
      holidayWorkingDays: 1,
      outdoorWorkingDays: 2,
      clDays: 1,
      elCount: 1,
      lwpDays: 0,
      chargeableLateDays: 2,
      earlyLeaveHours: 1,
      extraBreakHours: 1,
    },
    DEFAULT_POINT_CONFIG
  );

  // Positive: 3*1 + 1*2 + 2*1.5 = 8.0
  // Negative: (CL is neutral = 0) + 1*1 (EL) + 0*1 (LWP) + 2*0.5 (Late) + 1*0.5 (Early) + 1*0.5 (Break) = 3.0
  assert.equal(result.positive, 8);
  assert.equal(result.negative, 3);
  assert.equal(result.net, 5);
});

test('previewPayrollPoints returns zeros when disabled', () => {
  const result = previewPayrollPoints(
    {
      extraHours: 5,
      holidayWorkingDays: 1,
      outdoorWorkingDays: 0,
      clDays: 2,
      elCount: 0,
      lwpDays: 0,
      chargeableLateDays: 0,
      earlyLeaveHours: 0,
      extraBreakHours: 0,
    },
    { ...DEFAULT_POINT_CONFIG, pointSystemEnabled: false }
  );

  assert.deepEqual(result, { positive: 0, negative: 0, net: 0 });
});

test('previewPayrollPoints awards without-late bonus per on-time working day', () => {
  const result = previewPayrollPoints(
    {
      extraHours: 0,
      holidayWorkingDays: 0,
      outdoorWorkingDays: 0,
      clDays: 0,
      elCount: 0,
      lwpDays: 0,
      lateCount: 0,
      onTimeWorkingDays: 15,
      chargeableLateDays: 0,
      earlyLeaveHours: 0,
      extraBreakHours: 0,
    },
    DEFAULT_POINT_CONFIG
  );

  assert.deepEqual(result, { positive: 3.75, negative: 0, net: 3.75 });
});

test('summarizeStaffPoints aggregates positive, negative, and category totals', () => {
  const entries: StaffPoint[] = [
    {
      id: '1',
      staffId: 's1',
      periodId: '2026-12',
      pointType: 'POSITIVE',
      category: 'OVERTIME',
      points: 2.5,
      createdBy: 'SYSTEM',
      createdAt: '2026-12-04T00:00:00Z',
    },
    {
      id: '2',
      staffId: 's1',
      periodId: '2026-12',
      pointType: 'NEGATIVE',
      category: 'LEAVE_CL',
      points: 1,
      createdBy: 'SYSTEM',
      createdAt: '2026-12-04T00:00:00Z',
    },
  ];

  const summary = summarizeStaffPoints(entries);
  assert.equal(summary.totalPositive, 2.5);
  assert.equal(summary.totalNegative, 1);
  assert.equal(summary.netPoints, 1.5);
  assert.equal(summary.byCategory.OVERTIME, 2.5);
  assert.equal(summary.byCategory.LEAVE_CL, -1);
});
