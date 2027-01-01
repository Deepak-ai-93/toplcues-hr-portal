/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  Award,
  ChevronDown,
  ChevronRight,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  TrendingDown,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { PointsBreakdownTable } from '../../components/points/PointsBreakdownTable';
import {
  addManualPointAdjustment,
  calculateStaffPointsForPeriod,
  listPayrollPeriods,
  listStaff,
  listStaffPoints,
} from '../../lib/api';
import { DEFAULT_COMPANY_TIMEZONE, getLocalDateAndTime } from '../../lib/leaveRules';
import { FIRST_PAYROLL_PERIOD_ID } from '../../lib/payrollCalculator';
import {
  POINT_CATEGORY_LABELS,
  formatPointCategory,
  formatSignedPoints,
  roundPoints,
  summarizeMonthlyPoints,
  summarizeStaffLeaderboard,
  summarizeStaffPoints,
} from '../../lib/pointsCalculator';
import type { PayrollPeriod, PointType, StaffPoint, StaffProfile } from '../../types';

type ViewMode = 'staff' | 'monthly' | 'entries';
type StandingFilter = 'ALL' | 'POSITIVE_NET' | 'NEGATIVE_NET' | 'POSITIVE_ENTRIES' | 'NEGATIVE_ENTRIES';
type SortOption = 'HIGH' | 'LOW' | 'NAME';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function formatPeriodLabel(periodId: string, periodsById: Map<string, PayrollPeriod>): string {
  const match = periodsById.get(periodId);
  if (match) return `${match.month} ${match.year}`;
  const [y, m] = periodId.split('-');
  const idx = parseInt(m, 10) - 1;
  if (y && MONTH_NAMES[idx]) return `${MONTH_NAMES[idx]} ${y}`;
  return periodId;
}

export const PointsManagementPage: React.FC = () => {
  const currentMonth = useMemo(
    () => getLocalDateAndTime(new Date(), DEFAULT_COMPANY_TIMEZONE).date.slice(0, 7),
    []
  );

  const [periods, setPeriods] = useState<PayrollPeriod[]>([]);
  const [selectedPeriod, setSelectedPeriod] = useState<string>(currentMonth);
  const [staffList, setStaffList] = useState<StaffProfile[]>([]);
  const [allPoints, setAllPoints] = useState<StaffPoint[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isRecalculating, setIsRecalculating] = useState(false);

  const [view, setView] = useState<ViewMode>('staff');
  const [searchTerm, setSearchTerm] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [standingFilter, setStandingFilter] = useState<StandingFilter>('ALL');
  const [sortBy, setSortBy] = useState<SortOption>('HIGH');
  const [focusedStaffId, setFocusedStaffId] = useState<string | null>(null);
  const [expandedStaffId, setExpandedStaffId] = useState<string | null>(null);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [adjStaffId, setAdjStaffId] = useState('');
  const [adjPeriodId, setAdjPeriodId] = useState('');
  const [adjType, setAdjType] = useState<PointType>('POSITIVE');
  const [adjPoints, setAdjPoints] = useState('1');
  const [adjReason, setAdjReason] = useState('');
  const [adjSaving, setAdjSaving] = useState(false);

  async function refreshData() {
    setIsLoading(true);
    setLoadError(null);
    try {
      const [periodRows, staffRows, pointRows] = await Promise.all([
        listPayrollPeriods(),
        listStaff(),
        listStaffPoints(),
      ]);
      setPeriods(periodRows);
      setStaffList(staffRows);
      setAllPoints(pointRows);

      setSelectedPeriod((prev) => {
        if (prev === 'ALL') return 'ALL';
        if (prev && (periodRows.some((p) => p.id === prev) || pointRows.some((pt) => pt.periodId === prev))) {
          return prev;
        }
        if (periodRows.some((p) => p.id === currentMonth)) return currentMonth;
        return periodRows[0]?.id ?? 'ALL';
      });

      setAdjStaffId((prev) => {
        if (prev) return prev;
        const firstEligible = staffRows.find((s) => s.status === 'Active' && !s.isOutsourced);
        return firstEligible?.id ?? '';
      });
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load staff points.');
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    void refreshData();
  }, []);

  const periodsById = useMemo(() => new Map(periods.map((p) => [p.id, p])), [periods]);

  const periodOptions = useMemo(() => {
    const ids = new Set<string>([
      ...periods.map((p) => p.id),
      ...allPoints.map((pt) => pt.periodId),
    ]);
    return Array.from(ids)
      .filter((id) => Boolean(id) && id >= FIRST_PAYROLL_PERIOD_ID)
      .sort((a, b) => b.localeCompare(a));
  }, [periods, allPoints]);

  const staffById = useMemo(() => new Map(staffList.map((s) => [s.id, s])), [staffList]);

  const staffNamesById = useMemo(
    () => new Map(staffList.map((s) => [s.id, `${s.fullName} (${s.employeeCode})`])),
    [staffList]
  );

  const outsourcedStaff = useMemo(() => staffList.filter((s) => s.isOutsourced), [staffList]);
  const outsourcedIds = useMemo(() => new Set(outsourcedStaff.map((s) => s.id)), [outsourcedStaff]);

  const eligibleAllPoints = useMemo(
    () => allPoints.filter((p) => !outsourcedIds.has(p.staffId)),
    [allPoints, outsourcedIds]
  );

  const departments = useMemo(
    () =>
      Array.from(
        new Set(
          staffList
            .filter((s) => !s.isOutsourced && s.department)
            .map((s) => s.department)
        )
      ).sort(),
    [staffList]
  );

  const availableCategories = useMemo(() => {
    const set = new Set<string>(eligibleAllPoints.map((p) => p.category));
    return Array.from(set).sort((a, b) => formatPointCategory(a).localeCompare(formatPointCategory(b)));
  }, [eligibleAllPoints]);

  // Base filtered points (period + department + category + entry-type + search)
  const scopedPoints = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return eligibleAllPoints.filter((p) => {
      if (selectedPeriod !== 'ALL' && p.periodId !== selectedPeriod) return false;
      const staff = staffById.get(p.staffId);
      if (departmentFilter !== 'ALL' && staff?.department !== departmentFilter) return false;
      if (categoryFilter !== 'ALL' && p.category !== categoryFilter) return false;
      if (standingFilter === 'POSITIVE_ENTRIES' && p.pointType !== 'POSITIVE') return false;
      if (standingFilter === 'NEGATIVE_ENTRIES' && p.pointType !== 'NEGATIVE') return false;
      if (q) {
        const hay = `${staff?.fullName || ''} ${staff?.employeeCode || ''} ${staff?.department || ''} ${p.reason || ''} ${formatPointCategory(p.category)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [eligibleAllPoints, selectedPeriod, staffById, departmentFilter, categoryFilter, standingFilter, searchTerm]);

  // Staff leaderboard with optional net standing filter & sort
  const rankedStaff = useMemo(() => {
    const base = summarizeStaffLeaderboard(scopedPoints, staffList);
    if (standingFilter === 'POSITIVE_NET') return base.filter((r) => r.netPoints > 0);
    if (standingFilter === 'NEGATIVE_NET') return base.filter((r) => r.netPoints < 0);
    return base;
  }, [scopedPoints, staffList, standingFilter]);

  const sortedLeaderboard = useMemo(() => {
    const copy = [...rankedStaff];
    if (sortBy === 'LOW') {
      copy.sort((a, b) => {
        if (a.netPoints !== b.netPoints) return a.netPoints - b.netPoints;
        return a.fullName.localeCompare(b.fullName);
      });
    } else if (sortBy === 'NAME') {
      copy.sort((a, b) => a.fullName.localeCompare(b.fullName));
    }
    return copy;
  }, [rankedStaff, sortBy]);

  // Always compute summary & high/low from the ranked list (highest net vs lowest net)
  const scopedSummary = useMemo(() => {
    const allowedIds =
      standingFilter === 'POSITIVE_NET' || standingFilter === 'NEGATIVE_NET'
        ? new Set(rankedStaff.map((r) => r.staffId))
        : null;
    const filteredForSummary = allowedIds
      ? scopedPoints.filter((p) => allowedIds.has(p.staffId))
      : scopedPoints;
    return summarizeStaffPoints(filteredForSummary);
  }, [scopedPoints, rankedStaff, standingFilter]);

  const highAchiever = rankedStaff[0] ?? null;
  const lowAchiever = rankedStaff.length > 1 ? rankedStaff[rankedStaff.length - 1] : null;
  const avgNet = rankedStaff.length > 0 ? roundPoints(scopedSummary.netPoints / rankedStaff.length) : 0;

  const maxAbsNet = useMemo(() => {
    let max = 0;
    for (const row of rankedStaff) {
      const abs = Math.abs(row.netPoints);
      if (abs > max) max = abs;
    }
    return max || 1;
  }, [rankedStaff]);

  // Monthly overview (respects department, category, entry type, search — ignores selectedPeriod so CEO can compare months)
  const monthlySummary = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const rows = eligibleAllPoints.filter((p) => {
      const staff = staffById.get(p.staffId);
      if (departmentFilter !== 'ALL' && staff?.department !== departmentFilter) return false;
      if (categoryFilter !== 'ALL' && p.category !== categoryFilter) return false;
      if (standingFilter === 'POSITIVE_ENTRIES' && p.pointType !== 'POSITIVE') return false;
      if (standingFilter === 'NEGATIVE_ENTRIES' && p.pointType !== 'NEGATIVE') return false;
      if (q) {
        const hay = `${staff?.fullName || ''} ${staff?.employeeCode || ''} ${staff?.department || ''} ${p.reason || ''} ${formatPointCategory(p.category)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return summarizeMonthlyPoints(rows, staffList);
  }, [eligibleAllPoints, staffById, staffList, departmentFilter, categoryFilter, standingFilter, searchTerm]);

  const entryRows = useMemo(() => {
    const allowedIds =
      standingFilter === 'POSITIVE_NET' || standingFilter === 'NEGATIVE_NET'
        ? new Set(rankedStaff.map((r) => r.staffId))
        : null;
    return scopedPoints.filter((p) => {
      if (focusedStaffId && p.staffId !== focusedStaffId) return false;
      if (allowedIds && !allowedIds.has(p.staffId)) return false;
      return true;
    });
  }, [scopedPoints, rankedStaff, standingFilter, focusedStaffId]);

  const hasActiveFilters =
    departmentFilter !== 'ALL' ||
    categoryFilter !== 'ALL' ||
    standingFilter !== 'ALL' ||
    searchTerm.trim().length > 0 ||
    sortBy !== 'HIGH' ||
    focusedStaffId !== null;

  function resetFilters() {
    setDepartmentFilter('ALL');
    setCategoryFilter('ALL');
    setStandingFilter('ALL');
    setSearchTerm('');
    setSortBy('HIGH');
    setFocusedStaffId(null);
    setExpandedStaffId(null);
  }

  function focusStaffEntries(staffId: string) {
    setFocusedStaffId(staffId);
    setView('entries');
  }

  function openAdjustmentModal() {
    const defaultPeriod = selectedPeriod !== 'ALL' ? selectedPeriod : (periodOptions[0] ?? currentMonth);
    setAdjPeriodId(defaultPeriod);
    setAdjReason('');
    setIsModalOpen(true);
  }

  async function handleRecalculate() {
    if (selectedPeriod === 'ALL') return;
    setIsRecalculating(true);
    try {
      const count = await calculateStaffPointsForPeriod(selectedPeriod, true);
      await refreshData();
      alert(`Recalculated points for ${selectedPeriod}: ${count} entry/entries generated.`);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to recalculate points.');
    } finally {
      setIsRecalculating(false);
    }
  }

  async function handleAddAdjustment(e: React.FormEvent) {
    e.preventDefault();
    if (!adjPeriodId || !adjStaffId || !adjReason.trim()) return;
    setAdjSaving(true);
    try {
      const created = await addManualPointAdjustment({
        staffId: adjStaffId,
        periodId: adjPeriodId,
        pointType: adjType,
        points: Number(adjPoints),
        reason: adjReason.trim(),
      });
      setAllPoints((prev) => [created, ...prev]);
      setIsModalOpen(false);
      setAdjReason('');
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to add manual point adjustment.');
    } finally {
      setAdjSaving(false);
    }
  }

  const periodHeading =
    selectedPeriod === 'ALL' ? 'All Months Total' : `${formatPeriodLabel(selectedPeriod, periodsById)} Total`;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">Points Management</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Monthly totals, staff standings, and top/low achievers at a glance.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Select month period"
            value={selectedPeriod}
            onChange={(e) => {
              setSelectedPeriod(e.target.value);
              setExpandedStaffId(null);
            }}
            className="text-xs font-medium px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
          >
            <option value="ALL">All Months</option>
            {periodOptions.map((id) => (
              <option key={id} value={id}>
                {formatPeriodLabel(id, periodsById)}
                {id === currentMonth ? ' (Current)' : ''}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={selectedPeriod === 'ALL' || isRecalculating}
            title={selectedPeriod === 'ALL' ? 'Select a specific month to recalculate' : 'Recalculate points for this month'}
            onClick={() => void handleRecalculate()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-45"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRecalculating ? 'animate-spin' : ''}`} />
            Recalculate
          </button>

          <button
            type="button"
            disabled={periodOptions.length === 0}
            onClick={openAdjustmentModal}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            Adjust Points
          </button>
        </div>
      </div>

      {loadError && (
        <div className="p-3 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
          {loadError}
        </div>
      )}

      {/* Minimal Executive Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* Month / Scope Net Total */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <span className="truncate">{periodHeading}</span>
            <Award className="w-4 h-4 text-indigo-500 shrink-0" />
          </div>
          <div
            className={`mt-1.5 text-2xl font-bold tabular-nums tracking-tight ${
              scopedSummary.netPoints >= 0
                ? 'text-indigo-600 dark:text-indigo-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {formatSignedPoints(scopedSummary.netPoints)}
          </div>
          <div className="mt-1 flex items-center gap-2 text-[11px] tabular-nums">
            <span className="text-emerald-600 dark:text-emerald-400 font-medium">
              +{scopedSummary.totalPositive.toFixed(2)}
            </span>
            <span className="text-slate-300 dark:text-slate-700">•</span>
            <span className="text-rose-600 dark:text-rose-400 font-medium">
              -{scopedSummary.totalNegative.toFixed(2)}
            </span>
          </div>
        </div>

        {/* Eligible Staff Count + Average */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <span>Staff Points Count</span>
            <Users className="w-4 h-4 text-slate-400 shrink-0" />
          </div>
          <div className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight text-slate-900 dark:text-slate-100">
            {rankedStaff.length}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            Avg {formatSignedPoints(avgNet)} / staff
          </div>
        </div>

        {/* High Achiever */}
        <button
          type="button"
          disabled={!highAchiever}
          onClick={() => highAchiever && focusStaffEntries(highAchiever.staffId)}
          className="text-left bg-white dark:bg-slate-900 rounded-xl border border-emerald-200/80 dark:border-emerald-900/60 p-4 transition-colors hover:border-emerald-400 dark:hover:border-emerald-700 disabled:opacity-70 disabled:hover:border-emerald-200/80"
        >
          <div className="flex items-center justify-between text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
            <span>High Achiever</span>
            <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          </div>
          {highAchiever ? (
            <>
              <div className="mt-1.5 flex items-baseline justify-between gap-2">
                <span className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                  {highAchiever.fullName}
                </span>
                <span className="text-lg font-bold tabular-nums text-emerald-600 dark:text-emerald-400 shrink-0">
                  {formatSignedPoints(highAchiever.netPoints)}
                </span>
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {highAchiever.employeeCode} · {highAchiever.department}
              </div>
            </>
          ) : (
            <div className="mt-2 text-sm text-slate-400">—</div>
          )}
        </button>

        {/* Low Achiever */}
        <button
          type="button"
          disabled={!lowAchiever}
          onClick={() => lowAchiever && focusStaffEntries(lowAchiever.staffId)}
          className="text-left bg-white dark:bg-slate-900 rounded-xl border border-rose-200/80 dark:border-rose-900/60 p-4 transition-colors hover:border-rose-400 dark:hover:border-rose-700 disabled:opacity-70 disabled:hover:border-rose-200/80"
        >
          <div className="flex items-center justify-between text-[11px] font-medium text-rose-700 dark:text-rose-400">
            <span>Low Achiever</span>
            <TrendingDown className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
          </div>
          {lowAchiever ? (
            <>
              <div className="mt-1.5 flex items-baseline justify-between gap-2">
                <span className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                  {lowAchiever.fullName}
                </span>
                <span
                  className={`text-lg font-bold tabular-nums shrink-0 ${
                    lowAchiever.netPoints < 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {formatSignedPoints(lowAchiever.netPoints)}
                </span>
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {lowAchiever.employeeCode} · {lowAchiever.department}
              </div>
            </>
          ) : (
            <div className="mt-2 text-sm text-slate-400">—</div>
          )}
        </button>
      </div>

      {/* View Tabs + Filters */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 text-xs font-semibold">
            {(
              [
                { id: 'staff', label: `Staff Totals (${rankedStaff.length})` },
                { id: 'monthly', label: `Monthly (${monthlySummary.length})` },
                { id: 'entries', label: `Entries (${entryRows.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setView(tab.id)}
                className={`px-3 py-1 rounded-md transition-colors ${
                  view === tab.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            {focusedStaffId && view === 'entries' && (
              <button
                type="button"
                onClick={() => setFocusedStaffId(null)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 font-medium"
              >
                <span>{staffById.get(focusedStaffId)?.fullName || focusedStaffId}</span>
                <X className="w-3 h-3" />
              </button>
            )}
            {outsourcedStaff.length > 0 && (
              <span className="hidden md:inline text-[11px] text-amber-700 dark:text-amber-400">
                {outsourcedStaff.length} outsourced excluded
              </span>
            )}
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40"
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search staff, code, dept..."
              className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder-slate-400"
            />
          </div>

          <select
            aria-label="Filter by department"
            value={departmentFilter}
            onChange={(e) => setDepartmentFilter(e.target.value)}
            className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200"
          >
            <option value="ALL">All Departments</option>
            {departments.map((dept) => (
              <option key={dept} value={dept}>
                {dept}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200"
          >
            <option value="ALL">All Categories</option>
            {(availableCategories.length > 0 ? availableCategories : Object.keys(POINT_CATEGORY_LABELS)).map((cat) => (
              <option key={cat} value={cat}>
                {formatPointCategory(cat)}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by standing or point type"
            value={standingFilter}
            onChange={(e) => setStandingFilter(e.target.value as StandingFilter)}
            className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200"
          >
            <option value="ALL">All Staff & Types</option>
            <option value="POSITIVE_NET">Positive Net Only (+)</option>
            <option value="NEGATIVE_NET">Negative Net Only (−)</option>
            <option value="POSITIVE_ENTRIES">Bonus Entries Only (+)</option>
            <option value="NEGATIVE_ENTRIES">Deduction Entries Only (−)</option>
          </select>

          <select
            aria-label="Sort staff standings"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortOption)}
            disabled={view !== 'staff'}
            className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 disabled:opacity-45"
          >
            <option value="HIGH">Sort: Highest First</option>
            <option value="LOW">Sort: Lowest First</option>
            <option value="NAME">Sort: Name (A–Z)</option>
          </select>
        </div>
      </div>

      {/* Main Content */}
      {isLoading ? (
        <div className="p-8 text-center text-xs text-slate-500">Loading points summary...</div>
      ) : view === 'staff' ? (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase tracking-wider text-[10px]">
                <tr>
                  <th className="py-2.5 px-4 font-semibold w-12">#</th>
                  <th className="py-2.5 px-4 font-semibold">Staff</th>
                  <th className="py-2.5 px-4 font-semibold text-right">+ Earned</th>
                  <th className="py-2.5 px-4 font-semibold text-right">− Deducted</th>
                  <th className="py-2.5 px-4 font-semibold text-right w-44">Total Net</th>
                  <th className="py-2.5 px-3 font-semibold w-10"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {sortedLeaderboard.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-400">
                      <Award className="w-6 h-6 mx-auto mb-2 opacity-40" />
                      No staff points match the current filters.
                    </td>
                  </tr>
                ) : (
                  sortedLeaderboard.map((row) => {
                    const isTop = highAchiever?.staffId === row.staffId;
                    const isLow = lowAchiever?.staffId === row.staffId;
                    const isExpanded = expandedStaffId === row.staffId;
                    const barPct = Math.min(100, Math.round((Math.abs(row.netPoints) / maxAbsNet) * 100));
                    const categoryItems = Object.entries(row.byCategory).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));

                    return (
                      <React.Fragment key={row.staffId}>
                        <tr
                          onClick={() => setExpandedStaffId(isExpanded ? null : row.staffId)}
                          className="cursor-pointer hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                        >
                          <td className="py-2.5 px-4 tabular-nums">
                            <span
                              className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-[11px] font-bold ${
                                isTop
                                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                  : isLow
                                  ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {row.rank}
                            </span>
                          </td>
                          <td className="py-2.5 px-4">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-semibold text-slate-900 dark:text-slate-100">
                                {row.fullName}
                              </span>
                              {isTop && (
                                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                                  High
                                </span>
                              )}
                              {isLow && (
                                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                                  Low
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              {row.employeeCode} · {row.department}
                            </div>
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono text-emerald-600 dark:text-emerald-400">
                            {row.totalPositive > 0 ? `+${row.totalPositive.toFixed(2)}` : '—'}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono text-rose-600 dark:text-rose-400">
                            {row.totalNegative > 0 ? `-${row.totalNegative.toFixed(2)}` : '—'}
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            <div className="flex items-center justify-end gap-2.5">
                              <div className="hidden sm:block w-16 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${
                                    row.netPoints >= 0 ? 'bg-emerald-500' : 'bg-rose-500'
                                  }`}
                                  style={{ width: `${barPct}%` }}
                                />
                              </div>
                              <span
                                className={`font-mono font-bold tabular-nums min-w-[3.75rem] ${
                                  row.netPoints > 0
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : row.netPoints < 0
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-slate-500'
                                }`}
                              >
                                {formatSignedPoints(row.netPoints)}
                              </span>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-slate-400">
                            {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                          </td>
                        </tr>

                        {isExpanded && (
                          <tr className="bg-slate-50/70 dark:bg-slate-800/30">
                            <td colSpan={6} className="px-4 py-3">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {categoryItems.map(([cat, val]) => (
                                    <span
                                      key={cat}
                                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border ${
                                        val >= 0
                                          ? 'bg-emerald-50/70 border-emerald-200 text-emerald-700 dark:bg-emerald-950/30 dark:border-emerald-900 dark:text-emerald-300'
                                          : 'bg-rose-50/70 border-rose-200 text-rose-700 dark:bg-rose-950/30 dark:border-rose-900 dark:text-rose-300'
                                      }`}
                                    >
                                      <span>{formatPointCategory(cat)}</span>
                                      <span className="font-mono font-semibold">{formatSignedPoints(val)}</span>
                                    </span>
                                  ))}
                                </div>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    focusStaffEntries(row.staffId);
                                  }}
                                  className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                                >
                                  View {row.entryCount} {row.entryCount === 1 ? 'entry' : 'entries'} →
                                </button>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : view === 'monthly' ? (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase tracking-wider text-[10px]">
                <tr>
                  <th className="py-2.5 px-4 font-semibold">Month</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Staff</th>
                  <th className="py-2.5 px-4 font-semibold text-right">+ Earned</th>
                  <th className="py-2.5 px-4 font-semibold text-right">− Deducted</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Net Total</th>
                  <th className="py-2.5 px-4 font-semibold">High Achiever</th>
                  <th className="py-2.5 px-4 font-semibold">Low Achiever</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {monthlySummary.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-400">
                      <Award className="w-6 h-6 mx-auto mb-2 opacity-40" />
                      No monthly point records found.
                    </td>
                  </tr>
                ) : (
                  monthlySummary.map((m) => (
                    <tr
                      key={m.periodId}
                      onClick={() => {
                        setSelectedPeriod(m.periodId);
                        setView('staff');
                      }}
                      className={`cursor-pointer hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors ${
                        selectedPeriod === m.periodId ? 'bg-indigo-50/40 dark:bg-indigo-950/20' : ''
                      }`}
                    >
                      <td className="py-3 px-4 font-semibold text-slate-900 dark:text-slate-100">
                        {formatPeriodLabel(m.periodId, periodsById)}
                        <span className="ml-2 text-[10px] font-mono font-normal text-slate-400">{m.periodId}</span>
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums text-slate-600 dark:text-slate-300">
                        {m.staffCount}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-emerald-600 dark:text-emerald-400">
                        +{m.totalPositive.toFixed(2)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-rose-600 dark:text-rose-400">
                        -{m.totalNegative.toFixed(2)}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono font-bold ${
                          m.netPoints >= 0
                            ? 'text-indigo-600 dark:text-indigo-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {formatSignedPoints(m.netPoints)}
                      </td>
                      <td className="py-3 px-4">
                        {m.highAchiever ? (
                          <div className="flex items-center gap-1.5">
                            <span className="text-slate-800 dark:text-slate-200 font-medium">
                              {m.highAchiever.fullName}
                            </span>
                            <span className="font-mono text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                              {formatSignedPoints(m.highAchiever.netPoints)}
                            </span>
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-3 px-4">
                        {m.lowAchiever ? (
                          <div className="flex items-center gap-1.5">
                            <span className="text-slate-800 dark:text-slate-200 font-medium">
                              {m.lowAchiever.fullName}
                            </span>
                            <span
                              className={`font-mono text-[11px] font-semibold ${
                                m.lowAchiever.netPoints < 0
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {formatSignedPoints(m.lowAchiever.netPoints)}
                            </span>
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <PointsBreakdownTable points={entryRows} staffNamesById={staffNamesById} showStaffColumn />
      )}

      {/* Manual Adjustment Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 w-full max-w-md shadow-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Manual Point Adjustment ({adjPeriodId})
              </h3>
              <button type="button" onClick={() => setIsModalOpen(false)} className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddAdjustment} className="p-4 space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Month *</label>
                  <select
                    value={adjPeriodId}
                    onChange={(e) => setAdjPeriodId(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    {periodOptions.map((id) => (
                      <option key={id} value={id}>
                        {formatPeriodLabel(id, periodsById)}
                      </option>
                    ))}
                  </select>
                </div>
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
