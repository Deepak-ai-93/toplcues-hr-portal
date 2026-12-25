/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { AttendancePunch, AttendancePunchType } from '../types';
import { roundToPaise } from './payrollCalculator';

export interface DailyAttendanceInput {
  workDate: string; // YYYY-MM-DD in company timezone
  shiftStartTime?: string; // HH:mm
  shiftEndTime?: string; // HH:mm
  allowedBreakMinutes?: number; // default 45
  lateGraceMinutes?: number; // default 10
  todayIst?: string; // YYYY-MM-DD
  punches: Array<Pick<AttendancePunch, 'punchType' | 'punchedAt' | 'trustStatus'>>;
}

export interface DailyAttendanceSummary {
  firstIn: string | null;
  lastOut: string | null;
  totalBreakMinutes: number;
  allowedBreakMinutes: number;
  extraBreakMinutes: number;
  extraBreakHours: number;
  grossSpanMinutes: number;
  netWorkingMinutes: number;
  netWorkingHours: number;
  isLate: boolean;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  earlyLeaveHours: number;
  extraMinutes: number;
  extraHours: number;
  missingPunchOut: boolean;
  flaggedCount: number;
  status: 'PRESENT' | 'LATE' | 'ON_BREAK' | 'ABSENT' | 'FLAGGED';
  suggestedNextPunch: AttendancePunchType;
}

function parseShiftDateTimeMs(workDate: string, hhmm: string): number {
  const [y, m, d] = workDate.split('-').map(Number);
  const [hh, mm] = (hhmm || '09:00').slice(0, 5).split(':').map(Number);
  // Shift times are interpreted in IST (+05:30)
  const utcMs = Date.UTC(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0) - 5.5 * 60 * 60 * 1000;
  return utcMs;
}

export function getSuggestedNextPunch(lastPunchType?: AttendancePunchType | null): AttendancePunchType {
  if (!lastPunchType) return 'IN';
  if (lastPunchType === 'IN') return 'BREAK_START';
  if (lastPunchType === 'BREAK_START') return 'BREAK_END';
  if (lastPunchType === 'BREAK_END') return 'OUT';
  return 'IN';
}

export function computeDailyAttendanceSummary(input: DailyAttendanceInput): DailyAttendanceSummary {
  const allowedBreakMinutes = Math.max(0, Number(input.allowedBreakMinutes ?? 45) || 0);
  const lateGraceMinutes = Math.max(0, Number(input.lateGraceMinutes ?? 10) || 0);
  const sorted = [...input.punches].sort(
    (a, b) => new Date(a.punchedAt).getTime() - new Date(b.punchedAt).getTime()
  );

  let firstIn: string | null = null;
  let lastOut: string | null = null;
  let breakStartMs: number | null = null;
  let totalBreakMinutes = 0;
  let flaggedCount = 0;
  let lastType: AttendancePunchType | null = null;

  for (const p of sorted) {
    lastType = p.punchType;
    const ms = new Date(p.punchedAt).getTime();
    if (!Number.isFinite(ms)) continue;

    if (p.trustStatus === 'FLAGGED') flaggedCount += 1;

    if (p.punchType === 'IN') {
      if (!firstIn) firstIn = p.punchedAt;
    } else if (p.punchType === 'BREAK_START') {
      if (breakStartMs === null) breakStartMs = ms;
    } else if (p.punchType === 'BREAK_END') {
      if (breakStartMs !== null) {
        totalBreakMinutes += Math.max(0, (ms - breakStartMs) / 60000);
        breakStartMs = null;
      }
    } else if (p.punchType === 'OUT') {
      lastOut = p.punchedAt;
      if (breakStartMs !== null) {
        totalBreakMinutes += Math.max(0, (ms - breakStartMs) / 60000);
        breakStartMs = null;
      }
    }
  }

  totalBreakMinutes = roundToPaise(totalBreakMinutes);
  const extraBreakMinutes = roundToPaise(Math.max(0, totalBreakMinutes - allowedBreakMinutes));
  const extraBreakHours = roundToPaise(extraBreakMinutes / 60);

  let grossSpanMinutes = 0;
  let netWorkingMinutes = 0;
  if (firstIn && lastOut) {
    grossSpanMinutes = roundToPaise(
      Math.max(0, (new Date(lastOut).getTime() - new Date(firstIn).getTime()) / 60000)
    );
    netWorkingMinutes = roundToPaise(Math.max(0, grossSpanMinutes - totalBreakMinutes));
  }

  const shiftStartMs = parseShiftDateTimeMs(input.workDate, input.shiftStartTime || '09:00');
  let shiftEndMs = parseShiftDateTimeMs(input.workDate, input.shiftEndTime || '18:00');
  if (shiftEndMs <= shiftStartMs) shiftEndMs += 24 * 60 * 60 * 1000;

  let isLate = false;
  let lateMinutes = 0;
  if (firstIn) {
    const inMs = new Date(firstIn).getTime();
    if (inMs > shiftStartMs + lateGraceMinutes * 60000) {
      isLate = true;
      lateMinutes = roundToPaise((inMs - shiftStartMs) / 60000);
    }
  }

  let earlyLeaveMinutes = 0;
  let extraMinutes = 0;
  if (lastOut) {
    const outMs = new Date(lastOut).getTime();
    if (outMs < shiftEndMs) {
      earlyLeaveMinutes = roundToPaise((shiftEndMs - outMs) / 60000);
    } else if (outMs > shiftEndMs) {
      const rawExtra = roundToPaise((outMs - shiftEndMs) / 60000);
      extraMinutes = rawExtra >= 30 ? rawExtra : 0;
    }
  }

  const missingPunchOut = Boolean(
    firstIn && !lastOut && input.todayIst && input.workDate < input.todayIst
  );

  let status: DailyAttendanceSummary['status'] = 'PRESENT';
  if (!firstIn && !lastOut) status = 'ABSENT';
  else if (lastType === 'BREAK_START') status = 'ON_BREAK';
  else if (flaggedCount > 0) status = 'FLAGGED';
  else if (isLate) status = 'LATE';

  return {
    firstIn,
    lastOut,
    totalBreakMinutes,
    allowedBreakMinutes,
    extraBreakMinutes,
    extraBreakHours,
    grossSpanMinutes,
    netWorkingMinutes,
    netWorkingHours: roundToPaise(netWorkingMinutes / 60),
    isLate,
    lateMinutes,
    earlyLeaveMinutes,
    earlyLeaveHours: roundToPaise(earlyLeaveMinutes / 60),
    extraMinutes,
    extraHours: roundToPaise(extraMinutes / 60),
    missingPunchOut,
    flaggedCount,
    status,
    suggestedNextPunch: getSuggestedNextPunch(lastType),
  };
}

export function formatMinutesAsHm(minutes: number): string {
  const safe = Math.max(0, Math.round(Number(minutes) || 0));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h === 0) return `${m}m`;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

export function formatIstTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata',
  });
}

export function getTodayIstDate(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}
