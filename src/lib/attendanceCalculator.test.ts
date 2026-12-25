/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeDailyAttendanceSummary,
  formatMinutesAsHm,
  getSuggestedNextPunch,
} from './attendanceCalculator';

test('getSuggestedNextPunch cycles IN -> BREAK_START -> BREAK_END -> OUT -> IN', () => {
  assert.equal(getSuggestedNextPunch(null), 'IN');
  assert.equal(getSuggestedNextPunch('IN'), 'BREAK_START');
  assert.equal(getSuggestedNextPunch('BREAK_START'), 'BREAK_END');
  assert.equal(getSuggestedNextPunch('BREAK_END'), 'OUT');
  assert.equal(getSuggestedNextPunch('OUT'), 'IN');
});

test('on-time full shift with normal 45-min break has 0 late, 0 extra break, 0 OT', () => {
  const res = computeDailyAttendanceSummary({
    workDate: '2026-12-25',
    shiftStartTime: '09:00',
    shiftEndTime: '18:00',
    allowedBreakMinutes: 45,
    lateGraceMinutes: 10,
    todayIst: '2026-12-25',
    punches: [
      { punchType: 'IN', punchedAt: '2026-12-25T09:05:00+05:30', trustStatus: 'VERIFIED' },
      { punchType: 'BREAK_START', punchedAt: '2026-12-25T13:00:00+05:30', trustStatus: 'VERIFIED' },
      { punchType: 'BREAK_END', punchedAt: '2026-12-25T13:45:00+05:30', trustStatus: 'VERIFIED' },
      { punchType: 'OUT', punchedAt: '2026-12-25T18:00:00+05:30', trustStatus: 'VERIFIED' },
    ],
  });

  assert.equal(res.isLate, false);
  assert.equal(res.lateMinutes, 0);
  assert.equal(res.totalBreakMinutes, 45);
  assert.equal(res.extraBreakMinutes, 0);
  assert.equal(res.earlyLeaveMinutes, 0);
  assert.equal(res.extraMinutes, 0);
  assert.equal(res.netWorkingMinutes, 490);
  assert.equal(res.status, 'PRESENT');
});

test('late arrival, extra break, and OT >= 30 min calculate accurately', () => {
  const res = computeDailyAttendanceSummary({
    workDate: '2026-12-25',
    shiftStartTime: '09:00',
    shiftEndTime: '18:00',
    allowedBreakMinutes: 45,
    lateGraceMinutes: 10,
    todayIst: '2026-12-25',
    punches: [
      { punchType: 'IN', punchedAt: '2026-12-25T09:20:00+05:30', trustStatus: 'VERIFIED' },
      { punchType: 'BREAK_START', punchedAt: '2026-12-25T13:00:00+05:30', trustStatus: 'VERIFIED' },
      { punchType: 'BREAK_END', punchedAt: '2026-12-25T14:15:00+05:30', trustStatus: 'VERIFIED' }, // 75m (30m extra)
      { punchType: 'OUT', punchedAt: '2026-12-25T18:45:00+05:30', trustStatus: 'VERIFIED' }, // 45m OT
    ],
  });

  assert.equal(res.isLate, true);
  assert.equal(res.lateMinutes, 20);
  assert.equal(res.totalBreakMinutes, 75);
  assert.equal(res.extraBreakMinutes, 30);
  assert.equal(res.extraBreakHours, 0.5);
  assert.equal(res.extraMinutes, 45);
  assert.equal(res.extraHours, 0.75);
  assert.equal(res.status, 'LATE');
});

test('OT below 30 min is ignored and past missing OUT is flagged', () => {
  const shortOt = computeDailyAttendanceSummary({
    workDate: '2026-12-25',
    shiftStartTime: '09:00',
    shiftEndTime: '18:00',
    todayIst: '2026-12-25',
    punches: [
      { punchType: 'IN', punchedAt: '2026-12-25T09:00:00+05:30', trustStatus: 'VERIFIED' },
      { punchType: 'OUT', punchedAt: '2026-12-25T18:20:00+05:30', trustStatus: 'VERIFIED' },
    ],
  });
  assert.equal(shortOt.extraMinutes, 0);

  const missingOut = computeDailyAttendanceSummary({
    workDate: '2026-12-24',
    shiftStartTime: '09:00',
    shiftEndTime: '18:00',
    todayIst: '2026-12-25',
    punches: [
      { punchType: 'IN', punchedAt: '2026-12-24T09:00:00+05:30', trustStatus: 'VERIFIED' },
    ],
  });
  assert.equal(missingOut.missingPunchOut, true);
  assert.equal(formatMinutesAsHm(95), '1h 35m');
});

test('PIN fallback / flagged punch sets status FLAGGED and early leave calculates', () => {
  const res = computeDailyAttendanceSummary({
    workDate: '2026-12-25',
    shiftStartTime: '09:00',
    shiftEndTime: '18:00',
    todayIst: '2026-12-25',
    punches: [
      { punchType: 'IN', punchedAt: '2026-12-25T09:00:00+05:30', trustStatus: 'FLAGGED' },
      { punchType: 'OUT', punchedAt: '2026-12-25T17:00:00+05:30', trustStatus: 'VERIFIED' },
    ],
  });
  assert.equal(res.status, 'FLAGGED');
  assert.equal(res.flaggedCount, 1);
  assert.equal(res.earlyLeaveMinutes, 60);
  assert.equal(res.earlyLeaveHours, 1);
});
