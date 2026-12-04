/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { LeaveCalendar } from '../../components/calendar/LeaveCalendar';
import { getMyLeaveCalendarMonth } from '../../lib/api';
import { toMonthKey } from '../../lib/leaveCalendarUtils';
import type { LeaveCalendarEntry } from '../../types';

export const StaffLeaveCalendarPage: React.FC = () => {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [monthIndex0, setMonthIndex0] = useState(now.getMonth());
  const [entries, setEntries] = useState<LeaveCalendarEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    setIsLoading(true);
    getMyLeaveCalendarMonth(toMonthKey(year, monthIndex0))
      .then(setEntries)
      .catch(() => setEntries([]))
      .finally(() => setIsLoading(false));
  }, [year, monthIndex0]);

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
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">My Leave Calendar</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          View your approved leaves across the month. Click any date for details.
        </p>
      </div>
      <LeaveCalendar
        year={year}
        monthIndex0={monthIndex0}
        entries={entries}
        showStaffNames={false}
        isLoading={isLoading}
        onPrevMonth={handlePrev}
        onNextMonth={handleNext}
      />
    </div>
  );
};
