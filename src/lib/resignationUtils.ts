/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { DocumentType, ResignationRequest, StaffProfile } from '../types';
import { addDaysToIsoDate, DEFAULT_COMPANY_TIMEZONE, getLocalDateAndTime } from './leaveRules';

export const DEFAULT_EXIT_DOC_DOWNLOAD_DAYS = 5;
export const DEFAULT_REJOIN_COOLDOWN_DAYS = 30;

export const EXIT_DOCUMENT_TYPES: DocumentType[] = [
  'EXPERIENCE_LETTER',
  'RELIEVING_LETTER',
  'FNF_STATEMENT',
  'EXIT_SALARY_SLIP',
  'OTHER_EXIT_DOC',
];

export const EXIT_DOCUMENT_LABELS: Record<string, string> = {
  EXPERIENCE_LETTER: 'Experience Letter',
  RELIEVING_LETTER: 'Relieving Letter',
  FNF_STATEMENT: 'Full & Final (FnF) Statement',
  EXIT_SALARY_SLIP: 'Salary Slip (Exit Copy)',
  OTHER_EXIT_DOC: 'Other Exit Document',
};

export function isExitDocumentType(docType: DocumentType): boolean {
  return EXIT_DOCUMENT_TYPES.includes(docType);
}

export function getTodayIst(now: Date = new Date()): string {
  return getLocalDateAndTime(now, DEFAULT_COMPANY_TIMEZONE).date;
}

export function getEffectiveLwd(
  resignation?: Pick<ResignationRequest, 'finalLwd' | 'hrApprovedLwd' | 'lastWorkingDate'> | null,
  staff?: Pick<StaffProfile, 'leavingDate'> | null
): string | null {
  const raw =
    resignation?.finalLwd ||
    resignation?.hrApprovedLwd ||
    resignation?.lastWorkingDate ||
    staff?.leavingDate ||
    null;
  return raw ? raw.slice(0, 10) : null;
}

/**
 * Returns ISO timestamp for `lwd + days` at 23:59:59 Asia/Kolkata (+05:30).
 */
export function computeExitDocsExpiryIso(
  lwd: string,
  days: number = DEFAULT_EXIT_DOC_DOWNLOAD_DAYS
): string {
  const safeDays = Math.max(0, Math.floor(Number.isFinite(days) ? days : DEFAULT_EXIT_DOC_DOWNLOAD_DAYS));
  const endDate = addDaysToIsoDate(lwd.slice(0, 10), safeDays);
  return `${endDate}T23:59:59+05:30`;
}

export interface ExitDocsWindowState {
  isExpired: boolean;
  msRemaining: number;
  daysRemaining: number;
  hoursRemaining: number;
  label: string;
}

export function getExitDocsWindowState(
  expiresAt?: string | null,
  now: Date = new Date()
): ExitDocsWindowState {
  if (!expiresAt) {
    return {
      isExpired: false,
      msRemaining: Infinity,
      daysRemaining: 0,
      hoursRemaining: 0,
      label: 'Active',
    };
  }
  const expiryMs = Date.parse(expiresAt);
  if (!Number.isFinite(expiryMs)) {
    return {
      isExpired: false,
      msRemaining: Infinity,
      daysRemaining: 0,
      hoursRemaining: 0,
      label: 'Active',
    };
  }

  const diff = expiryMs - now.getTime();
  if (diff <= 0) {
    return {
      isExpired: true,
      msRemaining: 0,
      daysRemaining: 0,
      hoursRemaining: 0,
      label: 'Download window expired',
    };
  }

  const totalHours = Math.ceil(diff / (60 * 60 * 1000));
  const days = Math.floor(diff / (24 * 60 * 60 * 1000));
  const hours = Math.floor((diff % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));
  const label =
    days >= 1
      ? `${days}d ${hours}h left to download`
      : totalHours >= 1
      ? `${totalHours}h left to download`
      : 'Less than 1h left';

  return {
    isExpired: false,
    msRemaining: diff,
    daysRemaining: days,
    hoursRemaining: hours,
    label,
  };
}

/**
 * True when staff should be locked into Post-Exit Portal Mode:
 * - status is already 'Left' (or non-Active), OR
 * - leavingDate / approved finalLwd is strictly before today (IST).
 */
export function isPostExitStaff(
  staff?: Pick<StaffProfile, 'status' | 'leavingDate'> | null,
  approvedResignation?: Pick<ResignationRequest, 'status' | 'finalLwd' | 'lastWorkingDate'> | null,
  todayIst: string = getTodayIst()
): boolean {
  if (!staff) return false;
  if (staff.status !== 'Active') return true;
  if (staff.leavingDate && staff.leavingDate.slice(0, 10) < todayIst) return true;
  if (approvedResignation?.status === 'APPROVED') {
    const lwd = (approvedResignation.finalLwd || approvedResignation.lastWorkingDate || '').slice(0, 10);
    if (lwd && lwd < todayIst) return true;
  }
  return false;
}

export interface RejoinEligibility {
  eligible: boolean;
  eligibleDate: string | null;
  daysRemaining: number;
}

export function getRejoinEligibility(
  lwd?: string | null,
  cooldownDays: number = DEFAULT_REJOIN_COOLDOWN_DAYS,
  todayIst: string = getTodayIst()
): RejoinEligibility {
  if (!lwd) return { eligible: true, eligibleDate: null, daysRemaining: 0 };
  const safeCooldown = Math.max(0, Math.floor(Number.isFinite(cooldownDays) ? cooldownDays : DEFAULT_REJOIN_COOLDOWN_DAYS));
  if (safeCooldown === 0) return { eligible: true, eligibleDate: lwd.slice(0, 10), daysRemaining: 0 };

  const eligibleDate = addDaysToIsoDate(lwd.slice(0, 10), safeCooldown);
  const todayMs = Date.parse(`${todayIst}T00:00:00Z`);
  const eligMs = Date.parse(`${eligibleDate}T00:00:00Z`);
  const diffDays = Math.ceil((eligMs - todayMs) / (24 * 60 * 60 * 1000));
  return {
    eligible: diffDays <= 0,
    eligibleDate,
    daysRemaining: Math.max(0, diffDays),
  };
}

export function formatNoticeCountdown(lwd?: string | null, todayIst: string = getTodayIst()): string {
  if (!lwd) return '';
  const cleanLwd = lwd.slice(0, 10);
  const diffDays = Math.round(
    (Date.parse(`${cleanLwd}T00:00:00Z`) - Date.parse(`${todayIst}T00:00:00Z`)) / (24 * 60 * 60 * 1000)
  );
  if (diffDays > 1) return `${diffDays} days remaining`;
  if (diffDays === 1) return 'Tomorrow is your last working day';
  if (diffDays === 0) return 'Today is your last working day';
  return `Exited ${Math.abs(diffDays)} day${Math.abs(diffDays) === 1 ? '' : 's'} ago`;
}

export type ExitAccessReason =
  | 'ACTIVE'
  | 'EXIT_DOWNLOAD_WINDOW'
  | 'EXIT_WINDOW_EXPIRED'
  | 'INACTIVE'
  | 'LEFT'
  | 'NO_STAFF_PROFILE'
  | 'STAFF_NOT_FOUND';

export interface StaffExitAccessState {
  canLogin: boolean;
  isPostExit: boolean;
  inExitWindow: boolean;
  exitDocsExpiresAt: string | null;
  reason: ExitAccessReason;
}

/**
 * Pure client-side mirror of public.get_my_exit_access_status().
 * Allows read-only portal login while inside the 5-day (or extended) exit window,
 * and blocks login once the window expires or when staff status is Inactive.
 */
export function getStaffExitAccessState(
  staff?: Pick<StaffProfile, 'status' | 'leavingDate'> | null,
  approvedResignation?: Pick<ResignationRequest, 'status' | 'finalLwd' | 'lastWorkingDate' | 'exitDocsExpiresAt'> | null,
  now: Date = new Date()
): StaffExitAccessState {
  if (!staff) {
    return {
      canLogin: true,
      isPostExit: false,
      inExitWindow: false,
      exitDocsExpiresAt: null,
      reason: 'NO_STAFF_PROFILE',
    };
  }

  const todayIst = getTodayIst(now);
  const isPostExit = isPostExitStaff(staff, approvedResignation, todayIst);
  const hasApproved = approvedResignation?.status === 'APPROVED';
  const lwd = hasApproved
    ? (approvedResignation?.finalLwd || approvedResignation?.lastWorkingDate || '').slice(0, 10)
    : null;
  const expiresAt = hasApproved
    ? approvedResignation?.exitDocsExpiresAt || (lwd ? computeExitDocsExpiryIso(lwd) : null)
    : null;
  const windowState = expiresAt ? getExitDocsWindowState(expiresAt, now) : null;

  if (staff.status === 'Inactive') {
    return {
      canLogin: false,
      isPostExit: true,
      inExitWindow: false,
      exitDocsExpiresAt: expiresAt,
      reason: hasApproved && windowState?.isExpired ? 'EXIT_WINDOW_EXPIRED' : 'INACTIVE',
    };
  }

  if (hasApproved && windowState?.isExpired) {
    return {
      canLogin: false,
      isPostExit: true,
      inExitWindow: false,
      exitDocsExpiresAt: expiresAt,
      reason: 'EXIT_WINDOW_EXPIRED',
    };
  }

  if (staff.status === 'Left') {
    if (hasApproved && windowState && !windowState.isExpired) {
      return {
        canLogin: true,
        isPostExit: true,
        inExitWindow: true,
        exitDocsExpiresAt: expiresAt,
        reason: 'EXIT_DOWNLOAD_WINDOW',
      };
    }
    return {
      canLogin: false,
      isPostExit: true,
      inExitWindow: false,
      exitDocsExpiresAt: expiresAt,
      reason: 'LEFT',
    };
  }

  if (isPostExit && hasApproved && windowState && !windowState.isExpired) {
    return {
      canLogin: true,
      isPostExit: true,
      inExitWindow: true,
      exitDocsExpiresAt: expiresAt,
      reason: 'EXIT_DOWNLOAD_WINDOW',
    };
  }

  return {
    canLogin: true,
    isPostExit,
    inExitWindow: false,
    exitDocsExpiresAt: expiresAt,
    reason: 'ACTIVE',
  };
}
