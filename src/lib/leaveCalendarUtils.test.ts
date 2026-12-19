import assert from 'node:assert/strict';
import test from 'node:test';
import { buildMonthGrid, getLeavesForDate, groupLeavesByDate, toMonthKey } from './leaveCalendarUtils';
import type { LeaveCalendarEntry } from '../types';

test('toMonthKey formats YYYY-MM correctly', () => {
  assert.equal(toMonthKey(2026, 0), '2026-01');
  assert.equal(toMonthKey(2026, 11), '2026-12');
});

test('buildMonthGrid produces complete weeks and marks today', () => {
  const grid = buildMonthGrid(2026, 11, '2026-12-04');
  assert.ok(grid.length === 35 || grid.length === 42);
  const dec4 = grid.find((d) => d.isoDate === '2026-12-04');
  assert.ok(dec4);
  assert.equal(dec4.isCurrentMonth, true);
  assert.equal(dec4.isToday, true);
});

test('getLeavesForDate & groupLeavesByDate handle multi-day ranges', () => {
  const entries: LeaveCalendarEntry[] = [
    {
      id: 'l1',
      staffId: 's1',
      fullName: 'Rahul Sharma',
      employeeCode: 'EMP001',
      department: 'Engineering',
      leaveType: 'CL',
      startDate: '2026-12-03',
      endDate: '2026-12-05',
      days: 3,
      status: 'APPROVED',
    },
  ];

  assert.equal(getLeavesForDate(entries, '2026-12-02').length, 0);
  assert.equal(getLeavesForDate(entries, '2026-12-04').length, 1);

  const grid = buildMonthGrid(2026, 11, '2026-12-04');
  const grouped = groupLeavesByDate(entries, grid);
  assert.equal(grouped['2026-12-03']?.length, 1);
  assert.equal(grouped['2026-12-04']?.length, 1);
  assert.equal(grouped['2026-12-05']?.length, 1);
});

test('getLeavesForDate & groupLeavesByDate include HR_APPROVED entries', () => {
  const entries: LeaveCalendarEntry[] = [
    {
      id: 'l2',
      staffId: 's2',
      fullName: 'Deepak Bagada',
      employeeCode: 'EMP002',
      department: 'Operations',
      leaveType: 'EL',
      startDate: '2026-12-21',
      endDate: '2026-12-21',
      days: 1,
      status: 'HR_APPROVED',
    },
  ];

  assert.equal(getLeavesForDate(entries, '2026-12-21').length, 1);
  const grid = buildMonthGrid(2026, 11, '2026-12-19');
  const grouped = groupLeavesByDate(entries, grid);
  assert.equal(grouped['2026-12-21']?.[0]?.status, 'HR_APPROVED');
});
