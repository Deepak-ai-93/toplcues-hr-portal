/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Plus, RefreshCw, X } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { PointsBreakdownTable } from '../../components/points/PointsBreakdownTable';
import { PointsSummaryCard } from '../../components/points/PointsSummaryCard';
import {
  addManualPointAdjustment,
  calculateStaffPointsForPeriod,
  listPayrollPeriods,
  listStaff,
  listStaffPoints,
} from '../../lib/api';
import { DEFAULT_COMPANY_TIMEZONE, getLocalDateAndTime } from '../../lib/leaveRules';
import { summarizeStaffPoints } from '../../lib/pointsCalculator';
import type { PayrollPeriod, PointType, StaffPoint, StaffProfile } from '../../types';

export const PointsManagementPage: React.FC = () => {
  const [periods, setPeriods] = useState<PayrollPeriod[]>([]);
  const [selectedPeriod, setSelectedPeriod] = useState<string>('');
  const [staffList, setStaffList] = useState<StaffProfile[]>([]);
  const [points, setPoints] = useState<StaffPoint[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isRecalculating, setIsRecalculating] = useState(false);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [adjStaffId, setAdjStaffId] = useState('');
  const [adjType, setAdjType] = useState<PointType>('POSITIVE');
  const [adjPoints, setAdjPoints] = useState('1');
  const [adjReason, setAdjReason] = useState('');
  const [adjSaving, setAdjSaving] = useState(false);

  useEffect(() => {
    Promise.all([listPayrollPeriods(), listStaff()])
      .then(([periodRows, staffRows]) => {
        setPeriods(periodRows);
        const cur = getLocalDateAndTime(new Date(), DEFAULT_COMPANY_TIMEZONE).date.slice(0, 7);
        if (periodRows.some((p) => p.id === cur)) {
          setSelectedPeriod(cur);
        } else if (periodRows.length > 0) {
          setSelectedPeriod(periodRows[0].id);
        } else {
          setIsLoading(false);
        }
        setStaffList(staffRows);
        const firstEligible = staffRows.find((s) => s.status === 'Active' && !s.isOutsourced);
        if (firstEligible) setAdjStaffId(firstEligible.id);
      })
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : 'Failed to load periods or staff list.');
        setIsLoading(false);
      });
  }, []);

  async function loadPoints(periodId: string) {
    setIsLoading(true);
    setLoadError(null);
    try {
      const rows = await listStaffPoints(undefined, periodId || undefined);
      setPoints(rows);
    } catch (err) {
      setPoints([]);
      setLoadError(err instanceof Error ? err.message : 'Failed to load staff points.');
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    if (!selectedPeriod) return;
    void loadPoints(selectedPeriod);
  }, [selectedPeriod]);

  const staffNamesById = useMemo(
    () => new Map(staffList.map((s) => [s.id, `${s.fullName} (${s.employeeCode})`])),
    [staffList]
  );

  const outsourcedStaff = useMemo(
    () => staffList.filter((s) => s.isOutsourced),
    [staffList]
  );

  const outsourcedIds = useMemo(
    () => new Set(outsourcedStaff.map((s) => s.id)),
    [outsourcedStaff]
  );

  const eligiblePoints = useMemo(
    () => points.filter((p) => !outsourcedIds.has(p.staffId)),
    [points, outsourcedIds]
  );

  const summary = useMemo(() => summarizeStaffPoints(eligiblePoints), [eligiblePoints]);

  async function handleRecalculate() {
    if (!selectedPeriod) return;
    setIsRecalculating(true);
    try {
      const count = await calculateStaffPointsForPeriod(selectedPeriod, true);
      await loadPoints(selectedPeriod);
      alert(`Recalculated points for ${selectedPeriod}: ${count} entry/entries generated.`);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to recalculate points.');
    } finally {
      setIsRecalculating(false);
    }
  }

  async function handleAddAdjustment(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPeriod || !adjStaffId || !adjReason.trim()) return;
    setAdjSaving(true);
    try {
      const created = await addManualPointAdjustment({
        staffId: adjStaffId,
        periodId: selectedPeriod,
        pointType: adjType,
        points: Number(adjPoints),
        reason: adjReason.trim(),
      });
      setPoints((prev) => [created, ...prev]);
      setIsModalOpen(false);
      setAdjReason('');
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to add manual point adjustment.');
    } finally {
      setAdjSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">Points Management</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Team performance & attendance points calculated from payroll records plus manual HR adjustments.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedPeriod}
            onChange={(e) => setSelectedPeriod(e.target.value)}
            className="text-xs px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
          >
            {periods.map((p) => (
              <option key={p.id} value={p.id}>
                {p.month} {p.year}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={!selectedPeriod || isRecalculating}
            onClick={() => void handleRecalculate()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRecalculating ? 'animate-spin' : ''}`} />
            Recalculate Period
          </button>

          <button
            type="button"
            disabled={!selectedPeriod}
            onClick={() => setIsModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            Manual Adjustment
          </button>
        </div>
      </div>

      {loadError && (
        <div className="p-3 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
          {loadError}
        </div>
      )}

      {outsourcedStaff.length > 0 && (
        <div className="p-3 rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-300">
          <strong>Excluded (Outsourced — Work-Hours Basis):</strong>{' '}
          {outsourcedStaff.map((s) => s.fullName).join(', ')}. The point system does not apply to these staff members. Manage them in the <strong>Outsourcing</strong> tab.
        </div>
      )}

      <PointsSummaryCard summary={summary} title="Team Net Points" />

      {isLoading ? (
        <div className="p-8 text-center text-xs text-slate-500">Loading team points...</div>
      ) : (
        <PointsBreakdownTable points={eligiblePoints} staffNamesById={staffNamesById} showStaffColumn />
      )}

      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 w-full max-w-md shadow-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Manual Point Adjustment ({selectedPeriod})
              </h3>
              <button type="button" onClick={() => setIsModalOpen(false)} className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddAdjustment} className="p-4 space-y-3 text-xs">
              <div>
                <label className="block font-medium mb-1">Staff Member *</label>
                <select
                  value={adjStaffId}
                  onChange={(e) => setAdjStaffId(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  {staffList
                    .filter((s) => s.status === 'Active' && !s.isOutsourced)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.fullName} ({s.employeeCode})
                      </option>
                    ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Type *</label>
                  <select
                    value={adjType}
                    onChange={(e) => setAdjType(e.target.value as PointType)}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    <option value="POSITIVE">Positive (+)</option>
                    <option value="NEGATIVE">Negative (-)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Points *</label>
                  <input
                    type="number"
                    min="0.25"
                    step="0.25"
                    required
                    value={adjPoints}
                    onChange={(e) => setAdjPoints(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium mb-1">Reason *</label>
                <textarea
                  rows={2}
                  required
                  value={adjReason}
                  onChange={(e) => setAdjReason(e.target.value)}
                  placeholder="Extra client support, special recognition, etc."
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-3 py-1.5 rounded-lg font-medium text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={adjSaving}
                  className="px-3.5 py-1.5 rounded-lg font-semibold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {adjSaving ? 'Saving...' : 'Save Adjustment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
