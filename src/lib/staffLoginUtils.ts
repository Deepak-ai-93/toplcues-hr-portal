/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { StaffProfile, UserProfile } from '../types';

export interface StaffLoginRow {
  staff: StaffProfile;
  profile: UserProfile | null;
  hasLoggedIn: boolean;
  lastLoginMs: number;
}

export interface StaffLoginSummary {
  activeCount: number;
  activeLoggedInCount: number;
  activeNotLoggedInCount: number;
  recent7DaysCount: number;
  loginAdoptionPct: number;
}

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Match staff records to their portal login profiles by staffId or email.
 */
export function buildStaffLoginRows(
  staffList: StaffProfile[],
  profiles: UserProfile[]
): StaffLoginRow[] {
  const byStaffId = new Map<string, UserProfile>();
  const byEmail = new Map<string, UserProfile>();

  for (const profile of profiles) {
    if (profile.staffId) {
      byStaffId.set(profile.staffId, profile);
    }
    const normalizedEmail = (profile.email || '').trim().toLowerCase();
    if (normalizedEmail) {
      byEmail.set(normalizedEmail, profile);
    }
  }

  return staffList.map((staff) => {
    const normalizedStaffEmail = (staff.googleEmail || '').trim().toLowerCase();
    const normalizedPersonalEmail = (staff.personalEmail || '').trim().toLowerCase();
    const matchedProfile =
      byStaffId.get(staff.id) ??
      (normalizedStaffEmail ? byEmail.get(normalizedStaffEmail) : undefined) ??
      (normalizedPersonalEmail ? byEmail.get(normalizedPersonalEmail) : undefined) ??
      null;
    const lastLoginMs = matchedProfile?.lastLoginAt
      ? new Date(matchedProfile.lastLoginAt).getTime()
      : 0;

    return {
      staff,
      profile: matchedProfile,
      hasLoggedIn: Boolean(matchedProfile),
      lastLoginMs: Number.isNaN(lastLoginMs) ? 0 : lastLoginMs,
    };
  });
}

/**
 * Compute summary login metrics for active staff members.
 */
export function summarizeStaffLogins(rows: StaffLoginRow[], nowMs: number = Date.now()): StaffLoginSummary {
  const activeRows = rows.filter((r) => r.staff.status === 'Active');
  const activeLoggedInRows = activeRows.filter((r) => r.hasLoggedIn);
  const cutoff = nowMs - SEVEN_DAYS_MS;
  const recent7DaysCount = activeLoggedInRows.filter((r) => r.lastLoginMs >= cutoff).length;
  const loginAdoptionPct =
    activeRows.length > 0 ? Math.round((activeLoggedInRows.length / activeRows.length) * 100) : 0;

  return {
    activeCount: activeRows.length,
    activeLoggedInCount: activeLoggedInRows.length,
    activeNotLoggedInCount: activeRows.length - activeLoggedInRows.length,
    recent7DaysCount,
    loginAdoptionPct,
  };
}
