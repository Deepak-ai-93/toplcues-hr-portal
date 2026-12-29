/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import { PointsBreakdownTable } from '../../components/points/PointsBreakdownTable';
import { PointsSummaryCard } from '../../components/points/PointsSummaryCard';
import {
  getCompanySettings,
  listLeaveRequests,
  listPayrollPeriods,
  listStaffPoints,
} from '../../lib/api';
import { useAuth } from '../../lib/authContext';
import { DEFAULT_COMPANY_TIMEZONE, getLocalDateAndTime } from '../../lib/leaveRules';
import { extractPointConfig, roundPoints, summarizeStaffPoints } from '../../lib/pointsCalculator';
import type { LeaveRequest, PayrollPeriod, StaffPoint } from '../../types';

const currentMonthKey = () =>
  getLocalDateAndTime(new Date(), DEFAULT_COMPANY_TIMEZONE).date.slice(0, 7);

export const StaffPointsPage: React.FC = () => {
  const { staffProfile } = useAuth();
  const isOutsourced = Boolean(staffProfile?.isOutsourced);
  const [periods, setPeriods] = useState<PayrollPeriod[]>([]);
  const [selectedPeriod, setSelectedPeriod] = useState<string>('');
  const [points, setPoints] = useState<StaffPoint[]>([]);
  const [pendingLeaves, setPendingLeaves] = useState<LeaveRequest[]>([]);
  const [deductionPerLeaveDay, setDeductionPerLeaveDay] = useState<number>(1.0);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    Promise.all([listPayrollPeriods(), getCompanySettings()])
      .then(([rows, settings]) => {
        setPeriods(rows);
        const cur = currentMonthKey();
        if (rows.some((p) => p.id === cur)) {
          setSelectedPeriod(cur);
        } else {
          setSelectedPeriod('');
        }
        const cfg = extractPointConfig(settings);
        setDeductionPerLeaveDay(cfg.pointSystemEnabled ? cfg.pointDeductionPerLeaveDay : 0);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!staffProfile?.id || isOutsourced) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    Promise.all([
      listStaffPoints(staffProfile.id, selectedPeriod || undefined),
      listLeaveRequests(staffProfile.id),
    ])
      .then(([ptRows, leaveRows]) => {
        setPoints(ptRows);
        setPendingLeaves(
          leaveRows.filter(
            (l) =>
              l.status === 'PENDING' &&
              (!selectedPeriod || l.leaveMonth === selectedPeriod)
          )
        );
      })
      .finally(() => setIsLoading(false));
  }, [staffProfile?.id, selectedPeriod, isOutsourced]);

  // Combine recorded staff_points with live pending leave point previews (CL is neutral = 0 points)
  const combinedPoints = useMemo<StaffPoint[]>(() => {
    const actionablePending = pendingLeaves.filter(
      (l) => l.leaveType !== 'CL' && l.days > 0
    );
    if (deductionPerLeaveDay <= 0 || actionablePending.length === 0) return points;
    const pendingEntries: StaffPoint[] = actionablePending.map((l) => ({
      id: `pending-${l.id}`,
      staffId: l.staffId,
      periodId: l.leaveMonth,
      pointType: 'NEGATIVE',
      category: l.leaveType === 'EL' ? 'LEAVE_EL' : 'LEAVE_LWP',
      points: roundPoints(l.days * deductionPerLeaveDay),
      referenceId: l.id,
      reason: `Pending ${l.leaveType} leave (${l.startDate} to ${l.endDate})`,
      createdBy: 'PENDING_PREVIEW',
      createdAt: l.createdAt,
    }));
    return [...pendingEntries, ...points];
  }, [points, pendingLeaves, deductionPerLeaveDay]);

  const summary = useMemo(() => summarizeStaffPoints(combinedPoints), [combinedPoints]);

  if (isOutsourced) {
    return (
      <div className="space-y-5">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">My Performance Points</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Work-hours basis engagement.
          </p>
        </div>
        <div className="p-6 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 space-y-1.5">
          <div className="text-sm font-bold text-amber-900 dark:text-amber-200">
            Point System Not Applicable
          </div>
          <p className="text-xs text-amber-800 dark:text-amber-300">
            Your profile is configured as <strong>Outsourced (Work-Hours Basis)</strong>. The monthly performance and attendance point system does not apply to your account.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">My Performance Points</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Points earned from punctuality (without late), overtime, holiday &amp; outdoor work, and deductions from leaves or lates.
          </p>
        </div>

        <select
          value={selectedPeriod}
          onChange={(e) => setSelectedPeriod(e.target.value)}
          className="text-xs px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
        >
          <option value="">All Periods</option>
          {periods.map((p) => (
            <option key={p.id} value={p.id}>
              {p.month} {p.year}
            </option>
          ))}
        </select>
      </div>

      <PointsSummaryCard summary={summary} title="My Net Points" />

      {isLoading ? (
        <div className="p-8 text-center text-xs text-slate-500">Loading points...</div>
      ) : (
        <PointsBreakdownTable points={combinedPoints} />
      )}
    </div>
  );
};
