/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { buildMonthGrid, groupLeavesByDate } from '../../lib/leaveCalendarUtils';
import type { LeaveCalendarEntry, LeaveType } from '../../types';
import { CalendarDay } from './CalendarDay';
import { LeaveLegend } from './LeaveLegend';

interface LeaveCalendarProps {
  year: number;
  monthIndex0: number;
  entries: LeaveCalendarEntry[];
  showStaffNames?: boolean;
  canApply?: boolean;
  isLoading?: boolean;
  onPrevMonth: () => void;
  onNextMonth: () => void;
  onToday?: () => void;
  onDayClick?: (isoDate: string, entries: LeaveCalendarEntry[]) => void;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const LeaveCalendar: React.FC<LeaveCalendarProps> = ({
  year,
  monthIndex0,
  entries,
  showStaffNames = false,
  canApply = false,
  isLoading = false,
  onPrevMonth,
  onNextMonth,
  onToday,
  onDayClick,
}) => {
  const [selectedDay, setSelectedDay] = useState<{ isoDate: string; entries: LeaveCalendarEntry[] } | null>(null);
  const [typeFilter, setTypeFilter] = useState<LeaveType | 'ALL'>('ALL');

  const filteredEntries = useMemo(
    () => (typeFilter === 'ALL' ? entries : entries.filter((e) => e.leaveType === typeFilter)),
    [entries, typeFilter]
  );

  const monthLabel = useMemo(
    () =>
      new Date(Date.UTC(year, monthIndex0, 1)).toLocaleDateString('en-IN', {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      }),
    [year, monthIndex0]
  );

  const gridDays = useMemo(() => buildMonthGrid(year, monthIndex0), [year, monthIndex0]);
  const grouped = useMemo(() => groupLeavesByDate(filteredEntries, gridDays), [filteredEntries, gridDays]);

  return (
    <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onPrevMonth}
            aria-label="Previous month"
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 min-w-[140px] text-center">
            {monthLabel}
          </h2>
          <button
            type="button"
            onClick={onNextMonth}
            aria-label="Next month"
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          {onToday && (
            <button
              type="button"
              onClick={onToday}
              className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Today
            </button>
          )}
        </div>
        <LeaveLegend activeFilter={typeFilter} onFilterChange={setTypeFilter} />
      </div>

      {isLoading ? (
        <div className="p-12 text-center text-xs text-slate-500 dark:text-slate-400">
          Loading calendar...
        </div>
      ) : (
        <>
          <div className="grid grid-cols-7 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
            {WEEKDAYS.map((day) => (
              <div
                key={day}
                className="py-2 text-center text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 border-r last:border-r-0 border-slate-200 dark:border-slate-800"
              >
                {day}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {gridDays.map((day) => (
              <CalendarDay
                key={day.isoDate}
                day={day}
                entries={grouped[day.isoDate] ?? []}
                showStaffNames={showStaffNames}
                canApply={canApply}
                onSelect={(isoDate, dayEntries) => {
                  if (onDayClick) {
                    onDayClick(isoDate, dayEntries);
                  } else {
                    setSelectedDay({ isoDate, entries: dayEntries });
                  }
                }}
              />
            ))}
          </div>
        </>
      )}

      {selectedDay && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 w-full max-w-md shadow-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Leaves on {selectedDay.isoDate}
              </h3>
              <button
                type="button"
                onClick={() => setSelectedDay(null)}
                className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 max-h-80 overflow-y-auto space-y-2">
              {selectedDay.entries.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-4">
                  No approved leaves on this date.
                </p>
              ) : (
                selectedDay.entries.map((entry) => (
                  <div
                    key={entry.id}
                    className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2"
                  >
                    <div>
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {entry.fullName} ({entry.employeeCode})
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {[
                          entry.department,
                          `${entry.startDate} to ${entry.endDate} (${entry.days}d${entry.days === 0.5 ? ' Half' : ''})`,
                        ]
                          .filter(Boolean)
                          .join(' • ')}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {entry.status !== 'APPROVED' && (
                        <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200">
                          {entry.status === 'HR_APPROVED' ? 'HR Approved' : 'Pending'}
                        </span>
                      )}
                      <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                        {entry.leaveType}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
