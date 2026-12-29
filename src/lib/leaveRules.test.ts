import assert from 'node:assert/strict';
import test from 'node:test';
import { LeaveRequest, PayrollRuleConfig } from '../types';
import {
  countInclusiveDays,
  determineAutoLeaveType,
  formatLeaveError,
  isNextDayAfterCutoff,
  monthOf,
  NEXT_DAY_CUTOFF_BANNER,
  planLeaveSegments,
  summarizeLeaveBalance,
  validateLeaveDraft,
} from './leaveRules';

const rules: PayrollRuleConfig = {
  id: 'rules-v1.0',
  versionNumber: '1.0',
  clAllowedPerMonth: 7,
  elAllowedWithinCL: 1,
  excessELMultiplier: 1.5,
  lateAllowedGrace: 2,
  latesPerDeductionBlock: 2,
  latePenaltyDaysPerPair: 0.5,
  extraBreakRatePerHour: 50,
  earlyLeaveRatePerHour: 50,
  extraHoursRatePerHour: 100,
  holidayWorkingDayMultiplier: 1.5,
  outdoorWorkRatePerDay: 500,
  holidayHourlyRate: 150,
  status: 'Active',
  effectiveFrom: '2026-04-01',
  updatedBy: 'test',
  updatedAt: '2026-04-01T00:00:00.000Z',
};

function leave(partial: Partial<LeaveRequest>): LeaveRequest {
  return {
    id: partial.id ?? 'leave-1',
    staffId: partial.staffId ?? 'staff-1',
    leaveType: partial.leaveType ?? 'CL',
    leaveDuration: partial.leaveDuration,
    leaveHours: partial.leaveHours,
    startDate: partial.startDate ?? '2026-11-02',
    endDate: partial.endDate ?? '2026-11-02',
    days: partial.days ?? 1,
    leaveMonth: partial.leaveMonth ?? '2026-11',
    reason: partial.reason ?? 'Test',
    status: partial.status ?? 'APPROVED',
    appliedByEmail: 'staff@topclues.in',
    appliedOnBehalf: false,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
  };
}

test('counts inclusive days within a month', () => {
  assert.equal(countInclusiveDays('2026-11-03', '2026-11-05'), 3);
  assert.equal(countInclusiveDays('2026-11-05', '2026-11-05'), 1);
  assert.equal(countInclusiveDays('2026-11-05', '2026-11-03'), 0);
});

test('derives the leave month', () => {
  assert.equal(monthOf('2026-11-03'), '2026-11');
});

test('summarizes CL and EL balances', () => {
  const balance = summarizeLeaveBalance(
    [
      leave({ id: '1', leaveType: 'CL', days: 2 }),
      leave({ id: '2', leaveType: 'EL', days: 1, status: 'PENDING' }),
      leave({ id: '3', leaveType: 'LWP', days: 3 }),
      leave({ id: '4', leaveType: 'CL', days: 4, status: 'REJECTED' }),
    ],
    rules,
    '2026-11'
  );

  assert.equal(balance.clDays, 2);
  assert.equal(balance.elDays, 1);
  assert.equal(balance.elWithinCl, 1);
  assert.equal(balance.lwpDays, 3);
  assert.equal(balance.clRemaining, 4);
  assert.equal(balance.elRemaining, 0);

  const oneClOnly = summarizeLeaveBalance(
    [leave({ id: '10', leaveType: 'CL', days: 1, leaveMonth: '2026-12', startDate: '2026-12-12', endDate: '2026-12-12' })],
    { ...rules, clAllowedPerMonth: 1, elAllowedWithinCL: 1 },
    '2026-12'
  );
  assert.equal(oneClOnly.clRemaining, 0);
  assert.equal(oneClOnly.elRemaining, 1);
});

test('rejects EL beyond the monthly allowance', () => {
  const errors = validateLeaveDraft(
    { leaveType: 'EL', startDate: '2026-11-10', endDate: '2026-11-11', reason: 'Personal' },
    rules,
    []
  );
  assert.ok(errors.some((error) => error.includes('EL limit exceeded')));
});

test('rejects combined CL + EL beyond the CL allowance', () => {
  const errors = validateLeaveDraft(
    { leaveType: 'EL', startDate: '2026-11-20', endDate: '2026-11-20', reason: 'Personal' },
    rules,
    [leave({ id: 'cl-7', leaveType: 'CL', days: 7 })]
  );
  assert.ok(errors.some((error) => error.includes('CL limit exceeded')));
});

test('allows LWP without a balance cap and rejects cross-month ranges', () => {
  assert.deepEqual(
    validateLeaveDraft(
      { leaveType: 'LWP', startDate: '2026-11-02', endDate: '2026-11-21', reason: 'Medical' },
      rules,
      []
    ),
    []
  );

  const crossMonth = validateLeaveDraft(
    { leaveType: 'CL', startDate: '2026-11-30', endDate: '2026-12-01', reason: 'Travel' },
    rules,
    []
  );
  assert.ok(crossMonth.some((error) => error.includes('same calendar month')));
});

test('7 PM next-day EL-only rule: allows CL before 19:00 IST, restricts at/after 19:00 IST', () => {
  // 2026-11-10 18:59 IST === 2026-11-10 13:29 UTC
  const beforeCutoff = new Date('2026-11-10T13:29:00Z');
  assert.equal(
    isNextDayAfterCutoff('2026-11-11', { timeZone: 'Asia/Kolkata', cutoffTime: '19:00', enabled: true, now: beforeCutoff }),
    false
  );
  assert.deepEqual(
    validateLeaveDraft(
      { leaveType: 'CL', startDate: '2026-11-11', endDate: '2026-11-11', reason: 'Family function' },
      rules,
      [],
      { timeZone: 'Asia/Kolkata', cutoffTime: '19:00', enabled: true, now: beforeCutoff }
    ),
    []
  );

  // 2026-11-10 19:00 IST === 2026-11-10 13:30 UTC
  const exactCutoff = new Date('2026-11-10T13:30:00Z');
  assert.equal(
    isNextDayAfterCutoff('2026-11-11', { timeZone: 'Asia/Kolkata', cutoffTime: '19:00', enabled: true, now: exactCutoff }),
    true
  );

  // 2026-11-10 21:30 IST === 2026-11-10 16:00 UTC
  const afterCutoff = new Date('2026-11-10T16:00:00Z');
  const clBlocked = validateLeaveDraft(
    { leaveType: 'CL', startDate: '2026-11-11', endDate: '2026-11-11', reason: 'Personal' },
    rules,
    [],
    { timeZone: 'Asia/Kolkata', cutoffTime: '19:00', enabled: true, now: afterCutoff }
  );
  assert.ok(clBlocked.includes(NEXT_DAY_CUTOFF_BANNER));

  // EL is allowed after 19:00 for next-day when reason is provided
  assert.deepEqual(
    validateLeaveDraft(
      { leaveType: 'EL', startDate: '2026-11-11', endDate: '2026-11-11', reason: 'Medical emergency' },
      rules,
      [],
      { timeZone: 'Asia/Kolkata', cutoffTime: '19:00', enabled: true, now: afterCutoff }
    ),
    []
  );

  // 2+ days ahead after 19:00 is not restricted
  assert.equal(
    isNextDayAfterCutoff('2026-11-12', { timeZone: 'Asia/Kolkata', cutoffTime: '19:00', enabled: true, now: afterCutoff }),
    false
  );
});

test('7 PM next-day rule handles UTC vs Asia/Kolkata midnight rollover', () => {
  // 2026-11-10 19:00 UTC === 2026-11-11 00:30 IST (already Nov 11 in IST: same-day is short-notice, Nov 12 is not)
  const istPastMidnight = new Date('2026-11-10T19:00:00Z');
  assert.equal(
    isNextDayAfterCutoff('2026-11-11', { timeZone: 'Asia/Kolkata', cutoffTime: '19:00', enabled: true, now: istPastMidnight }),
    true
  );
  assert.equal(
    isNextDayAfterCutoff('2026-11-12', { timeZone: 'Asia/Kolkata', cutoffTime: '19:00', enabled: true, now: istPastMidnight }),
    false
  );
});

test('determineAutoLeaveType handles FIRST_HALF short-notice -> full EL and SECOND_HALF -> 0.5 day', () => {
  const afterCutoff = new Date('2026-11-10T16:00:00Z'); // 21:30 IST
  const cutoffCfg = { timeZone: 'Asia/Kolkata', cutoffTime: '19:00', enabled: true, now: afterCutoff };

  const firstHalfShort = determineAutoLeaveType('2026-11-11', '2026-11-11', rules, [], cutoffCfg, 'FIRST_HALF');
  assert.equal(firstHalfShort.leaveType, 'EL');
  assert.equal(firstHalfShort.effectiveDays, 1);

  const secondHalf = determineAutoLeaveType('2026-11-11', '2026-11-11', rules, [], cutoffCfg, 'SECOND_HALF');
  assert.equal(secondHalf.leaveType, 'CL');
  assert.equal(secondHalf.effectiveDays, 0.5);
});

test('determineAutoLeaveType classifies CL -> EL -> LWP and EL after cutoff', () => {
  const afterCutoff = new Date('2026-11-10T16:00:00Z'); // 21:30 IST
  const cutoffCfg = { timeZone: 'Asia/Kolkata', cutoffTime: '19:00', enabled: true, now: afterCutoff };

  // Next-day after cutoff -> EL
  const nextDayRes = determineAutoLeaveType('2026-11-11', '2026-11-11', rules, [], cutoffCfg);
  assert.equal(nextDayRes.leaveType, 'EL');

  // First leave with CL balance -> CL
  const firstLeave = determineAutoLeaveType('2026-11-15', '2026-11-15', rules, [], cutoffCfg);
  assert.equal(firstLeave.leaveType, 'CL');

  // When CL is exhausted on a normal future date -> LWP (EL is only for short-notice)
  const smallRules: PayrollRuleConfig = { ...rules, clAllowedPerMonth: 2, elAllowedWithinCL: 1 };
  const usedCl = [leave({ id: 'c1', leaveType: 'CL', days: 2 })];
  const afterClExhausted = determineAutoLeaveType('2026-11-15', '2026-11-15', smallRules, usedCl, cutoffCfg);
  assert.equal(afterClExhausted.leaveType, 'LWP');

  // When CL is exhausted on a post-7 PM next-day request -> falls back to LWP and EL is rejected by validation
  const shortNoticeAfterCl = determineAutoLeaveType('2026-11-11', '2026-11-11', smallRules, usedCl, cutoffCfg);
  assert.equal(shortNoticeAfterCl.leaveType, 'LWP');
  assert.ok(
    validateLeaveDraft(
      { leaveType: 'EL', startDate: '2026-11-11', endDate: '2026-11-11', reason: 'Urgent' },
      smallRules,
      usedCl,
      cutoffCfg
    ).length > 0
  );
  assert.deepEqual(
    validateLeaveDraft(
      { leaveType: 'LWP', startDate: '2026-11-11', endDate: '2026-11-11', reason: 'Urgent' },
      smallRules,
      usedCl,
      cutoffCfg
    ),
    []
  );

  // Default 1 CL / 1 EL monthly cap:
  // 0 CL + 1 EL -> EL allowed; 1 CL + 1 EL -> EL blocked and auto-classified as LWP
  const oneClRules: PayrollRuleConfig = { ...rules, clAllowedPerMonth: 1, elAllowedWithinCL: 1 };
  const zeroClOneEl = determineAutoLeaveType('2026-11-11', '2026-11-11', oneClRules, [], cutoffCfg);
  assert.equal(zeroClOneEl.leaveType, 'EL');
  assert.deepEqual(
    validateLeaveDraft(
      { leaveType: 'EL', startDate: '2026-11-11', endDate: '2026-11-11', reason: 'Urgent' },
      oneClRules,
      [],
      cutoffCfg
    ),
    []
  );

  const oneClUsed = [leave({ id: 'c-one', leaveType: 'CL', days: 1 })];
  const oneClPlusEl = determineAutoLeaveType('2026-11-11', '2026-11-11', oneClRules, oneClUsed, cutoffCfg);
  assert.equal(oneClPlusEl.leaveType, 'LWP');
  assert.ok(
    validateLeaveDraft(
      { leaveType: 'EL', startDate: '2026-11-11', endDate: '2026-11-11', reason: 'Urgent' },
      oneClRules,
      oneClUsed,
      cutoffCfg
    ).length > 0
  );

  // When both CL (1) + EL (1) = 2 are used -> LWP for future dates
  const usedAllPaid = [
    leave({ id: 'c1', leaveType: 'CL', days: 1 }),
    leave({ id: 'e1', leaveType: 'EL', days: 1 }),
  ];
  const lwpRes = determineAutoLeaveType('2026-11-15', '2026-11-15', smallRules, usedAllPaid, cutoffCfg);
  assert.equal(lwpRes.leaveType, 'LWP');
});

test('HOURLY leave validates 0.5-4 hours and does not consume CL/EL days', () => {
  const oneClRules: PayrollRuleConfig = { ...rules, clAllowedPerMonth: 1, elAllowedWithinCL: 1 };
  const autoHourly = determineAutoLeaveType('2026-11-15', '2026-11-15', oneClRules, [], undefined, 'HOURLY', 2);
  assert.equal(autoHourly.leaveDuration, 'HOURLY');
  assert.equal(autoHourly.leaveHours, 2);
  assert.equal(autoHourly.effectiveDays, 0);

  assert.deepEqual(
    validateLeaveDraft(
      {
        leaveType: 'LWP',
        leaveDuration: 'HOURLY',
        leaveHours: 1.5,
        startDate: '2026-11-15',
        endDate: '2026-11-15',
        reason: 'Doctor appointment',
      },
      oneClRules,
      []
    ),
    []
  );

  assert.ok(
    validateLeaveDraft(
      {
        leaveType: 'LWP',
        leaveDuration: 'HOURLY',
        leaveHours: 0.25,
        startDate: '2026-11-15',
        endDate: '2026-11-15',
        reason: 'Too short',
      },
      oneClRules,
      []
    ).length > 0
  );

  assert.ok(
    validateLeaveDraft(
      {
        leaveType: 'LWP',
        leaveDuration: 'HOURLY',
        leaveHours: 5,
        startDate: '2026-11-15',
        endDate: '2026-11-15',
        reason: 'Too long',
      },
      oneClRules,
      []
    ).length > 0
  );

  // 30 minutes (0.5 hr) is acceptable
  assert.deepEqual(
    validateLeaveDraft(
      {
        leaveType: 'LWP',
        leaveDuration: 'HOURLY',
        leaveHours: 0.5,
        startDate: '2026-11-15',
        endDate: '2026-11-15',
        reason: '30 min errand',
      },
      oneClRules,
      []
    ),
    []
  );

  // Per month 4 times only (approved/pending/HR_approved count; rejected/cancelled do not)
  const fourHourlyUsed: LeaveRequest[] = [
    leave({ id: 'h1', leaveType: 'LWP', leaveDuration: 'HOURLY', days: 0, status: 'APPROVED' }),
    leave({ id: 'h2', leaveType: 'LWP', leaveDuration: 'HOURLY', days: 0, status: 'APPROVED' }),
    leave({ id: 'h3', leaveType: 'LWP', leaveDuration: 'HOURLY', days: 0, status: 'HR_APPROVED' }),
    leave({ id: 'h4', leaveType: 'LWP', leaveDuration: 'HOURLY', days: 0, status: 'PENDING' }),
    leave({ id: 'h5', leaveType: 'LWP', leaveDuration: 'HOURLY', days: 0, status: 'REJECTED' }),
  ];
  assert.ok(
    validateLeaveDraft(
      {
        leaveType: 'LWP',
        leaveDuration: 'HOURLY',
        leaveHours: 0.5,
        startDate: '2026-11-20',
        endDate: '2026-11-20',
        reason: '5th hourly leave',
      },
      oneClRules,
      fourHourlyUsed
    ).some((err) => err.includes('maximum 4 hourly leaves'))
  );
});

test('Dec 26-30 full-day range stores all 5 inclusive days (not a single day)', () => {
  assert.equal(countInclusiveDays('2026-12-26', '2026-12-30'), 5);
  assert.equal(monthOf('2026-12-26'), '2026-12');
  assert.deepEqual(
    validateLeaveDraft(
      { leaveType: 'LWP', startDate: '2026-12-26', endDate: '2026-12-30', reason: 'Year-end travel' },
      rules,
      []
    ),
    []
  );
});

test('formatLeaveError translates technical errors into plain-language why & steps', () => {
  const clErr = formatLeaveError(
    'CL limit exceeded: 0.5 CL + 1 EL (within CL allowance) exceeds 1 days for 2026-12.'
  );
  assert.equal(clErr.title, 'Monthly Paid Leave (CL/EL) Limit Reached');
  assert.ok(clErr.why.includes('1 paid leave day'));
  assert.ok(clErr.steps.length >= 2);

  const hourlyErr = formatLeaveError('Monthly hourly leave limit (4 per month) exceeded for 2026-12.');
  assert.equal(hourlyErr.title, 'Monthly Hourly Leave Limit Reached (Max 4/Month)');
  assert.ok(hourlyErr.steps.length >= 2);

  const overlapErr = formatLeaveError(
    'Leave dates overlap with an existing pending or approved leave request.'
  );
  assert.equal(overlapErr.title, 'Leave Dates Overlap an Existing Request');

  const fallbackErr = formatLeaveError('Some unexpected network error');
  assert.equal(fallbackErr.title, 'Unable to Submit Leave Request');
  assert.equal(fallbackErr.why, 'Some unexpected network error');
});

test('planLeaveSegments splits multi-day FULL_DAY request into CL/EL + LWP instead of all LWP', () => {
  const oneClRules: PayrollRuleConfig = { ...rules, clAllowedPerMonth: 1, elAllowedWithinCL: 1 };
  // Kunjan scenario: 25-26 Dec (2 days) with 0 CL/EL used -> 1 CL (25 Dec) + 1 LWP (26 Dec)
  const kunjanPlan = planLeaveSegments('2026-12-25', '2026-12-26', oneClRules, []);
  assert.equal(kunjanPlan.isSplit, true);
  assert.equal(kunjanPlan.totalDays, 2);
  assert.equal(kunjanPlan.segments.length, 2);
  assert.equal(kunjanPlan.segments[0].leaveType, 'CL');
  assert.equal(kunjanPlan.segments[0].startDate, '2026-12-25');
  assert.equal(kunjanPlan.segments[0].endDate, '2026-12-25');
  assert.equal(kunjanPlan.segments[0].effectiveDays, 1);
  assert.equal(kunjanPlan.segments[1].leaveType, 'LWP');
  assert.equal(kunjanPlan.segments[1].startDate, '2026-12-26');
  assert.equal(kunjanPlan.segments[1].endDate, '2026-12-26');
  assert.equal(kunjanPlan.segments[1].effectiveDays, 1);

  // Kishan scenario: 14-16 Jan (3 days) with 0 CL/EL used -> 1 CL (14 Jan) + 2 LWP (15-16 Jan)
  const kishanPlan = planLeaveSegments('2027-01-14', '2027-01-16', oneClRules, []);
  assert.equal(kishanPlan.isSplit, true);
  assert.equal(kishanPlan.segments[0].leaveType, 'CL');
  assert.equal(kishanPlan.segments[0].effectiveDays, 1);
  assert.equal(kishanPlan.segments[1].leaveType, 'LWP');
  assert.equal(kishanPlan.segments[1].startDate, '2027-01-15');
  assert.equal(kishanPlan.segments[1].endDate, '2027-01-16');
  assert.equal(kishanPlan.segments[1].effectiveDays, 2);

  // Short-notice multi-day with 0 CL/EL used -> 1 EL + remaining LWP
  const afterCutoff = new Date('2026-12-24T16:00:00Z'); // 21:30 IST on Dec 24
  const shortPlan = planLeaveSegments(
    '2026-12-25',
    '2026-12-26',
    oneClRules,
    [],
    { timeZone: 'Asia/Kolkata', cutoffTime: '19:00', enabled: true, now: afterCutoff }
  );
  assert.equal(shortPlan.isSplit, true);
  assert.equal(shortPlan.segments[0].leaveType, 'EL');
  assert.equal(shortPlan.segments[1].leaveType, 'LWP');

  // If 1 CL is already used -> no split, all LWP
  const usedClPlan = planLeaveSegments(
    '2026-12-25',
    '2026-12-26',
    oneClRules,
    [leave({ id: 'used-1', leaveType: 'CL', days: 1, leaveMonth: '2026-12', startDate: '2026-12-05', endDate: '2026-12-05' })]
  );
  assert.equal(usedClPlan.isSplit, false);
  assert.equal(usedClPlan.segments.length, 1);
  assert.equal(usedClPlan.segments[0].leaveType, 'LWP');
  assert.equal(usedClPlan.segments[0].effectiveDays, 2);

  // If only 0.5 CL remains -> do not split a FULL_DAY multi-day range into fractional full-day rows
  const halfUsedPlan = planLeaveSegments(
    '2026-12-25',
    '2026-12-26',
    oneClRules,
    [leave({ id: 'half-1', leaveType: 'CL', days: 0.5, leaveMonth: '2026-12', startDate: '2026-12-05', endDate: '2026-12-05' })]
  );
  assert.equal(halfUsedPlan.isSplit, false);
  assert.equal(halfUsedPlan.segments[0].leaveType, 'LWP');
});
