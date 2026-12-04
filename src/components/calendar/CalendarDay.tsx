/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import type { CalendarGridDay } from '../../lib/leaveCalendarUtils';
import type { LeaveCalendarEntry } from '../../types';

interface CalendarDayProps {
  day: CalendarGridDay;
  entries: LeaveCalendarEntry[];
  showStaffNames?: boolean;
  onSelect: (isoDate: string, entries: LeaveCalendarEntry[]) => void;
}

const BADGE_COLORS: Record<LeaveCalendarEntry['leaveType'], string> = {
  CL: 'bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-300',
  EL: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300',
  LWP: 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300',
};

export const CalendarDay: React.FC<CalendarDayProps> = ({
  day,
  entries,
  showStaffNames = false,
  onSelect,
}) => {
  return (
    <button
      type="button"
      onClick={() => onSelect(day.isoDate, entries)}
      className={`min-h-[84px] sm:min-h-[96px] p-1.5 sm:p-2 border-b border-r border-slate-200 dark:border-slate-800 text-left flex flex-col justify-between transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50 ${
        !day.isCurrentMonth ? 'bg-slate-50/70 dark:bg-slate-950/60 text-slate-400' : 'bg-white dark:bg-slate-900'
      } ${day.isToday ? 'ring-2 ring-inset ring-indigo-500/70' : ''}`}
    >
      <div className="flex items-center justify-between gap-1">
        <span
          className={`text-xs font-semibold ${
            day.isToday
              ? 'px-1.5 py-0.5 rounded-full bg-indigo-600 text-white'
              : day.isCurrentMonth
              ? 'text-slate-800 dark:text-slate-200'
              : 'text-slate-400 dark:text-slate-600'
          }`}
        >
          {day.dayOfMonth}
        </span>
        {entries.length > 0 && showStaffNames && (
          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
            {entries.length} off
          </span>
        )}
      </div>

      <div className="mt-1 space-y-1 overflow-hidden">
        {entries.slice(0, 2).map((entry) => (
          <div
            key={`${day.isoDate}-${entry.id}`}
            className={`px-1.5 py-0.5 rounded text-[10px] font-medium truncate ${BADGE_COLORS[entry.leaveType]}`}
          >
            {showStaffNames ? `${entry.fullName.split(' ')[0]} (${entry.leaveType})` : entry.leaveType}
          </div>
        ))}
        {entries.length > 2 && (
          <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400 pl-1">
            +{entries.length - 2} more
          </div>
        )}
      </div>
    </button>
  );
};
