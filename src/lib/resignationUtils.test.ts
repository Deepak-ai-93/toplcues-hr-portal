import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeExitDocsExpiryIso,
  formatNoticeCountdown,
  getExitDocsWindowState,
  getRejoinEligibility,
  getStaffExitAccessState,
  isPostExitStaff,
} from './resignationUtils';

test('computeExitDocsExpiryIso sets 5 full calendar days post-LWD ending 23:59:59 IST', () => {
  assert.equal(computeExitDocsExpiryIso('2026-12-31', 5), '2027-01-05T23:59:59+05:30');
  assert.equal(computeExitDocsExpiryIso('2026-12-29', 5), '2027-01-03T23:59:59+05:30');
});

test('getExitDocsWindowState allows day 5 23:59:59 IST and expires at day 6 00:00:00 IST', () => {
  const expiresAt = computeExitDocsExpiryIso('2026-12-31', 5); // 2027-01-05T23:59:59+05:30
  const justBefore = new Date('2027-01-05T18:29:58Z'); // 23:59:58 IST
  const stateActive = getExitDocsWindowState(expiresAt, justBefore);
  assert.equal(stateActive.isExpired, false);

  const justAfter = new Date('2027-01-05T18:30:00Z'); // 2027-01-06 00:00:00 IST
  const stateExpired = getExitDocsWindowState(expiresAt, justAfter);
  assert.equal(stateExpired.isExpired, true);
  assert.equal(stateExpired.label, 'Download window expired');
});

test('isPostExitStaff distinguishes before LWD, on LWD, and after LWD', () => {
  const active = { status: 'Active' as const };
  const approved = { status: 'APPROVED' as const, finalLwd: '2026-12-31', lastWorkingDate: '2026-12-31' };

  assert.equal(isPostExitStaff(active, approved, '2026-12-30'), false);
  assert.equal(isPostExitStaff(active, approved, '2026-12-31'), false);
  assert.equal(isPostExitStaff(active, approved, '2027-01-01'), true);
  assert.equal(isPostExitStaff({ status: 'Left' }, null, '2026-12-29'), true);
});

test('getRejoinEligibility enforces cooldown days after LWD', () => {
  const locked = getRejoinEligibility('2026-12-31', 30, '2027-01-10');
  assert.equal(locked.eligible, false);
  assert.equal(locked.eligibleDate, '2027-01-30');
  assert.equal(locked.daysRemaining, 20);

  const unlocked = getRejoinEligibility('2026-12-31', 30, '2027-01-30');
  assert.equal(unlocked.eligible, true);
  assert.equal(unlocked.daysRemaining, 0);

  const immediate = getRejoinEligibility('2026-12-31', 0, '2027-01-01');
  assert.equal(immediate.eligible, true);
});

test('formatNoticeCountdown formats remaining, today, tomorrow, and exited', () => {
  assert.equal(formatNoticeCountdown('2026-12-31', '2026-12-29'), '2 days remaining');
  assert.equal(formatNoticeCountdown('2026-12-30', '2026-12-29'), 'Tomorrow is your last working day');
  assert.equal(formatNoticeCountdown('2026-12-29', '2026-12-29'), 'Today is your last working day');
  assert.equal(formatNoticeCountdown('2026-12-28', '2026-12-29'), 'Exited 1 day ago');
});

test('getStaffExitAccessState allows 5-day exit window login then blocks permanently after expiry', () => {
  const approved = {
    status: 'APPROVED' as const,
    finalLwd: '2026-12-20',
    lastWorkingDate: '2026-12-20',
    exitDocsExpiresAt: computeExitDocsExpiryIso('2026-12-20', 5), // 2026-12-25T23:59:59+05:30
  };

  // Before LWD (Active)
  const beforeLwd = getStaffExitAccessState({ status: 'Active' }, approved, new Date('2026-12-19T10:00:00Z'));
  assert.equal(beforeLwd.canLogin, true);
  assert.equal(beforeLwd.isPostExit, false);
  assert.equal(beforeLwd.reason, 'ACTIVE');

  // Post-LWD inside 5-day window (even if status is already Left)
  const inWindow = getStaffExitAccessState({ status: 'Left' }, approved, new Date('2026-12-23T10:00:00Z'));
  assert.equal(inWindow.canLogin, true);
  assert.equal(inWindow.isPostExit, true);
  assert.equal(inWindow.inExitWindow, true);
  assert.equal(inWindow.reason, 'EXIT_DOWNLOAD_WINDOW');

  // After 5-day window expires -> blocked
  const expired = getStaffExitAccessState({ status: 'Left' }, approved, new Date('2026-12-25T18:30:01Z'));
  assert.equal(expired.canLogin, false);
  assert.equal(expired.inExitWindow, false);
  assert.equal(expired.reason, 'EXIT_WINDOW_EXPIRED');

  // Manually Inactive -> blocked immediately
  const inactive = getStaffExitAccessState({ status: 'Inactive' }, null, new Date('2026-12-23T10:00:00Z'));
  assert.equal(inactive.canLogin, false);
  assert.equal(inactive.reason, 'INACTIVE');
});
