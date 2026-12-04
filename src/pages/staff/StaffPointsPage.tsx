/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import { PointsBreakdownTable } from '../../components/points/PointsBreakdownTable';
import { PointsSummaryCard } from '../../components/points/PointsSummaryCard';
import { listPayrollPeriods, listStaffPoints } from '../../lib/api';
import { useAuth } from '../../lib/authContext';
import { summarizeStaffPoints } from '../../lib/pointsCalculator';
import type { PayrollPeriod, StaffPoint } from '../../types';

export const StaffPointsPage: React.FC = () => {
  const { staffProfile } = useAuth();
  const [periods, setPeriods] = useState<PayrollPeriod[]>([]);
  const [selectedPeriod, setSelectedPeriod] = useState<string>('');
  const [points, setPoints] = useState<StaffPoint[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    listPayrollPeriods()
      .then((rows) => {
        setPeriods(rows);
        if (rows.length > 0) setSelectedPeriod(rows[0].id);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!staffProfile?.id) return;
    setIsLoading(true);
    listStaffPoints(staffProfile.id, selectedPeriod || undefined)
      .then(setPoints)
      .finally(() => setIsLoading(false));
  }, [staffProfile?.id, selectedPeriod]);

  const summary = useMemo(() => summarizeStaffPoints(points), [points]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">My Performance Points</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Points earned from overtime, holiday & outdoor work, and deductions from leaves or lates.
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
        <PointsBreakdownTable points={points} />
      )}
    </div>
  );
};
