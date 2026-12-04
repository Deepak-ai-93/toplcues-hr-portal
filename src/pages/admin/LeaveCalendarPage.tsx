/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { LeaveCalendar } from '../../components/calendar/LeaveCalendar';
import { UnavailableStaffCount } from '../../components/calendar/UnavailableStaffCount';
import { getStaffUnavailableOnDate, getTeamLeaveCalendarMonth } from '../../lib/api';
import { getTodayIsoLocal, toMonthKey } from '../../lib/leaveCalendarUtils';
import type { LeaveCalendarEntry, UnavailableStaffEntry } from '../../types';

export const LeaveCalendarPage: React.FC = () => {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [monthIndex0, setMonthIndex0] = useState(now.getMonth());
  const [entries, setEntries] = useState<LeaveCalendarEntry[]>([]);
  const [todayUnavailable, setTodayUnavailable] = useState<UnavailableStaffEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    setIsLoading(true);
    getTeamLeaveCalendarMonth(toMonthKey(year, monthIndex0))
      .then(setEntries)
      .catch(() => setEntries([]))
      .finally(() => setIsLoading(false));
  }, [year, monthIndex0]);

  useEffect(() => {
    getStaffUnavailableOnDate(getTodayIsoLocal())
      .then(setTodayUnavailable)
      .catch(() => setTodayUnavailable([]));
  }, []);

  const handlePrev = () => {
    if (monthIndex0 === 0) {
      setYear((y) => y - 1);
      setMonthIndex0(11);
    } else {
      setMonthIndex0((m) => m - 1);
    }
  };

  const handleNext = () => {
    if (monthIndex0 === 11) {
      setYear((y) => y + 1);
      setMonthIndex0(0);
    } else {
      setMonthIndex0((m) => m + 1);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">Team Leave Calendar</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Approved staff leaves by day. Click any date to inspect unavailable team members.
          </p>
        </div>
        <UnavailableStaffCount count={todayUnavailable.length} label="staff unavailable today" />
      </div>

      <LeaveCalendar
        year={year}
        monthIndex0={monthIndex0}
        entries={entries}
        showStaffNames
        isLoading={isLoading}
        onPrevMonth={handlePrev}
        onNextMonth={handleNext}
        onToday={() => {
          const today = new Date();
          setYear(today.getFullYear());
          setMonthIndex0(today.getMonth());
        }}
      />
    </div>
  );
};
