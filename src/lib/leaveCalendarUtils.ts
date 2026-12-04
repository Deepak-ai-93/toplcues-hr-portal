/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { LeaveCalendarEntry } from '../types';

export interface CalendarGridDay {
  isoDate: string; // YYYY-MM-DD
  dayOfMonth: number;
  isCurrentMonth: boolean;
  isToday: boolean;
}

export function formatIsoDate(year: number, monthIndex0: number, day: number): string {
  const d = new Date(Date.UTC(year, monthIndex0, day));
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function toMonthKey(year: number, monthIndex0: number): string {
  return `${year}-${String(monthIndex0 + 1).padStart(2, '0')}`;
}

export function getTodayIsoLocal(timeZone: string = 'Asia/Kolkata'): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

export function buildMonthGrid(year: number, monthIndex0: number, todayIso?: string): CalendarGridDay[] {
  const resolvedToday = todayIso ?? getTodayIsoLocal();
  const firstDayOfMonth = new Date(Date.UTC(year, monthIndex0, 1));
  const startWeekday = firstDayOfMonth.getUTCDay(); // 0 = Sun
  const daysInMonth = new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate();

  const cells: CalendarGridDay[] = [];

  // Leading days from previous month
  for (let i = startWeekday - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(year, monthIndex0, -i));
    const iso = formatIsoDate(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
    cells.push({
      isoDate: iso,
      dayOfMonth: d.getUTCDate(),
      isCurrentMonth: false,
      isToday: iso === resolvedToday,
    });
  }

  // Days in current month
  for (let day = 1; day <= daysInMonth; day++) {
    const iso = formatIsoDate(year, monthIndex0, day);
    cells.push({
      isoDate: iso,
      dayOfMonth: day,
      isCurrentMonth: true,
      isToday: iso === resolvedToday,
    });
  }

  // Trailing days to complete 6 rows (or 5 rows if exact)
  const totalCells = cells.length <= 35 ? 35 : 42;
  let nextDay = 1;
  while (cells.length < totalCells) {
    const d = new Date(Date.UTC(year, monthIndex0 + 1, nextDay));
    const iso = formatIsoDate(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
    cells.push({
      isoDate: iso,
      dayOfMonth: d.getUTCDate(),
      isCurrentMonth: false,
      isToday: iso === resolvedToday,
    });
    nextDay++;
  }

  return cells;
}

export function getLeavesForDate(
  entries: LeaveCalendarEntry[],
  isoDate: string
): LeaveCalendarEntry[] {
  return entries.filter((entry) => entry.startDate <= isoDate && entry.endDate >= isoDate);
}

export function groupLeavesByDate(
  entries: LeaveCalendarEntry[],
  days: CalendarGridDay[]
): Record<string, LeaveCalendarEntry[]> {
  const map: Record<string, LeaveCalendarEntry[]> = {};
  for (const day of days) {
    const matches = getLeavesForDate(entries, day.isoDate);
    if (matches.length > 0) {
      map[day.isoDate] = matches;
    }
  }
  return map;
}
