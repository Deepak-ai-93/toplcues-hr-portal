/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { LeaveCalendar } from '../../components/calendar/LeaveCalendar';
import { StaffApplyLeaveModal } from '../../components/leave/StaffApplyLeaveModal';
import {
  getCompanySettings,
  getMyLeaveCalendarMonth,
  getPayrollRules,
  listLeaveRequests,
} from '../../lib/api';
import { useAuth } from '../../lib/authContext';
import { toMonthKey } from '../../lib/leaveCalendarUtils';
import { DEFAULT_COMPANY_TIMEZONE, DEFAULT_NEXT_DAY_CUTOFF_TIME } from '../../lib/leaveRules';
import { DEFAULT_PAYROLL_RULES } from '../../lib/payrollCalculator';
import type {
  CompanySettings,
  LeaveCalendarEntry,
  LeaveRequest,
  PayrollRuleConfig,
} from '../../types';

export const StaffLeaveCalendarPage: React.FC = () => {
  const { staffProfile } = useAuth();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [monthIndex0, setMonthIndex0] = useState(now.getMonth());
  const [entries, setEntries] = useState<LeaveCalendarEntry[]>([]);
  const [requests, setRequests] = useState<LeaveRequest[]>([]);
  const [rules, setRules] = useState<PayrollRuleConfig>(DEFAULT_PAYROLL_RULES);
  const [companySettings, setCompanySettings] = useState<CompanySettings | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedDay, setSelectedDay] = useState<{
    isoDate: string;
    entries: LeaveCalendarEntry[];
  } | null>(null);

  const loadCalendar = useCallback(() => {
    setIsLoading(true);
    getMyLeaveCalendarMonth(toMonthKey(year, monthIndex0))
      .then(setEntries)
      .catch(() => setEntries([]))
      .finally(() => setIsLoading(false));
  }, [year, monthIndex0]);

  useEffect(() => {
    loadCalendar();
  }, [loadCalendar]);

  useEffect(() => {
    if (!staffProfile?.id) return;
    Promise.all([
      listLeaveRequests(staffProfile.id),
      getPayrollRules(DEFAULT_PAYROLL_RULES.id),
      getCompanySettings(),
    ])
      .then(([reqs, loadedRules, settings]) => {
        setRequests(reqs);
        if (loadedRules) setRules(loadedRules);
        if (settings) setCompanySettings(settings);
      })
      .catch(() => undefined);
  }, [staffProfile?.id]);

  const cutoffConfig = useMemo(
    () => ({
      timeZone: companySettings?.companyTimezone || DEFAULT_COMPANY_TIMEZONE,
      cutoffTime: companySettings?.nextDayLeaveCutoffTime || DEFAULT_NEXT_DAY_CUTOFF_TIME,
      enabled: companySettings?.nextDayElOnlyEnabled ?? true,
    }),
    [companySettings]
  );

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
          Click any date on the calendar to apply for leave or view existing leave details.
        </p>
      </div>

      <LeaveCalendar
        year={year}
        monthIndex0={monthIndex0}
        entries={entries}
        showStaffNames={false}
        canApply
        isLoading={isLoading}
        onPrevMonth={handlePrev}
        onNextMonth={handleNext}
        onToday={() => {
          const today = new Date();
          setYear(today.getFullYear());
          setMonthIndex0(today.getMonth());
        }}
        onDayClick={(isoDate, dayEntries) => setSelectedDay({ isoDate, entries: dayEntries })}
      />

      {selectedDay && (
        <StaffApplyLeaveModal
          initialDate={selectedDay.isoDate}
          existingOnDate={selectedDay.entries}
          rules={rules}
          requests={requests}
          cutoffConfig={cutoffConfig}
          onClose={() => setSelectedDay(null)}
          onSubmitted={() => {
            setSelectedDay(null);
            loadCalendar();
            if (staffProfile?.id) {
              listLeaveRequests(staffProfile.id).then(setRequests).catch(() => undefined);
            }
          }}
        />
      )}
    </div>
  );
};
