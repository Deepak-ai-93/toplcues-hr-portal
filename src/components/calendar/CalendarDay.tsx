/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Plus } from 'lucide-react';
import React from 'react';
import type { CalendarGridDay } from '../../lib/leaveCalendarUtils';
import type { LeaveCalendarEntry } from '../../types';

interface CalendarDayProps {
  day: CalendarGridDay;
  entries: LeaveCalendarEntry[];
  showStaffNames?: boolean;
  canApply?: boolean;
  onSelect: (isoDate: string, entries: LeaveCalendarEntry[]) => void;
}

const BADGE_COLORS: Record<LeaveCalendarEntry['leaveType'], string> = {
  CL: 'bg-blue-100 text-blue-800 border-l-2 border-blue-500 dark:bg-blue-950/70 dark:text-blue-200',
  EL: 'bg-amber-100 text-amber-800 border-l-2 border-amber-500 dark:bg-amber-950/70 dark:text-amber-200',
  LWP: 'bg-rose-100 text-rose-800 border-l-2 border-rose-500 dark:bg-rose-950/70 dark:text-rose-200',
};

const CELL_TINT: Record<LeaveCalendarEntry['leaveType'], string> = {
  CL: 'bg-blue-50/40 dark:bg-blue-950/15',
  EL: 'bg-amber-50/45 dark:bg-amber-950/15',
  LWP: 'bg-rose-50/45 dark:bg-rose-950/15',
};

export const CalendarDay: React.FC<CalendarDayProps> = ({
  day,
  entries,
  showStaffNames = false,
  canApply = false,
  onSelect,
}) => {
  const weekday = new Date(`${day.isoDate}T00:00:00Z`).getUTCDay();
  const isWeekend = weekday === 0 || weekday === 6;
  const primaryType = entries[0]?.leaveType;

  const baseBg = !day.isCurrentMonth
    ? 'bg-slate-50/70 dark:bg-slate-950/60 text-slate-400'
    : day.isToday
    ? 'bg-indigo-50/60 dark:bg-indigo-950/25'
    : primaryType
    ? CELL_TINT[primaryType]
    : isWeekend
    ? 'bg-slate-50/60 dark:bg-slate-900/50'
    : 'bg-white dark:bg-slate-900';

  return (
    <button
      type="button"
      onClick={() => onSelect(day.isoDate, entries)}
      className={`group min-h-[88px] sm:min-h-[100px] p-1.5 sm:p-2 border-b border-r border-slate-200 dark:border-slate-800 text-left flex flex-col justify-between transition-all hover:bg-indigo-50/50 dark:hover:bg-slate-800/70 ${baseBg} ${
        day.isToday ? 'ring-2 ring-inset ring-indigo-500' : ''
      }`}
    >
      <div className="flex items-center justify-between gap-1 w-full">
        <span
          className={`text-xs font-semibold ${
            day.isToday
              ? 'px-1.5 py-0.5 rounded-full bg-indigo-600 text-white shadow-xs'
              : day.isCurrentMonth
              ? isWeekend
                ? 'text-slate-500 dark:text-slate-400'
                : 'text-slate-800 dark:text-slate-200'
              : 'text-slate-400 dark:text-slate-600'
          }`}
        >
          {day.dayOfMonth}
        </span>

        {entries.length > 0 && showStaffNames ? (
          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-slate-900/10 dark:bg-slate-100/10 text-slate-700 dark:text-slate-200">
            {entries.length} off
          </span>
        ) : (
          canApply &&
          day.isCurrentMonth && (
            <span className="opacity-0 group-hover:opacity-100 transition-opacity inline-flex items-center gap-0.5 text-[10px] font-semibold text-indigo-600 dark:text-indigo-400">
              <Plus className="w-3 h-3" />
              Apply
            </span>
          )
        )}
      </div>

      <div className="mt-1 space-y-1 overflow-hidden w-full">
        {entries.slice(0, 2).map((entry) => (
          <div
            key={`${day.isoDate}-${entry.id}`}
            className={`px-1.5 py-0.5 rounded text-[10px] font-medium truncate ${BADGE_COLORS[entry.leaveType]} ${
              entry.status === 'PENDING' || entry.status === 'HR_APPROVED'
                ? 'opacity-80 border border-dashed border-current'
                : ''
            }`}
          >
            {showStaffNames
              ? `${entry.fullName.split(' ')[0]} (${entry.leaveType}${entry.days === 0.5 ? ' ½' : ''})`
              : `${entry.leaveType}${entry.days === 0.5 ? ' (½ day)' : ''}${
                  entry.status === 'PENDING'
                    ? ' • Pending'
                    : entry.status === 'HR_APPROVED'
                    ? ' • HR Approved'
                    : ''
                }`}
          </div>
        ))}
        {entries.length > 2 && (
          <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 pl-1">
            +{entries.length - 2} more
          </div>
        )}
      </div>
    </button>
  );
};
