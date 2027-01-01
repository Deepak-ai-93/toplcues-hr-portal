/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { IndianRupee, Lock, Pencil, Plus, Trash2, X } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import {
  deleteExpenseClaim,
  getPayrollRules,
  listExpenseClaims,
  submitExpenseClaim,
  updateExpenseClaim,
} from '../../lib/api';
import { useAuth } from '../../lib/authContext';
import {
  DEFAULT_PAYROLL_RULES,
  formatIndianCurrency,
  getCurrentIstMonthRange,
  getDaysInPeriod,
  isDateInCurrentIstMonth,
  roundToPaise,
} from '../../lib/payrollCalculator';
import type { ExpenseClaim, ExpenseClaimStatus, ExpenseClaimType, PayrollRuleConfig } from '../../types';

const STATUS_LABELS: Record<ExpenseClaimStatus, string> = {
  PENDING: 'Pending HR',
  HR_APPROVED: 'HR Approved (Pending CEO)',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
};

const STATUS_STYLES: Record<ExpenseClaimStatus, string> = {
  PENDING: 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
  HR_APPROVED: 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300',
  APPROVED: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
  REJECTED: 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300',
};

const CLAIM_LABELS: Record<ExpenseClaimType, string> = {
  OUTDOOR_DAY: 'Outdoor Work — No Night Stay (₹/day)',
  OUTDOOR_NIGHT_STAY: 'Outdoor Work — Stay Per Night (₹/night)',
  EXTRA_HOURS: 'Extra Hours / Overtime (Min 30 min)',
  HOLIDAY_DAY: 'Holiday Work — Full/Half Day (1.5×/day)',
  HOLIDAY_HOURS: 'Holiday Work — Hourly (₹/hr, Min 30 min)',
  PETROL_FUEL: 'Petrol / Fuel Reimbursement (₹5/km)',
  FOOD: 'Food Expense',
  TELECALLER_INCENTIVE: 'Telecaller Incentive',
  OTHER_EXPENSE: 'Other Work Expense',
};

const MIN_EXTRA_MINUTES = 30;
const PETROL_RATE_PER_KM = 5;

function stripAutoPrefix(description: string): string {
  const idx = description.indexOf(' — ');
  return idx >= 0 ? description.slice(idx + 3).trim() : description;
}

export const StaffExpenseClaimsPage: React.FC = () => {
  const { staffProfile } = useAuth();
  const [claims, setClaims] = useState<ExpenseClaim[]>([]);
  const [rules, setRules] = useState<PayrollRuleConfig>(DEFAULT_PAYROLL_RULES);
  const [isLoading, setIsLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'ALL' | ExpenseClaimStatus>('ALL');
  const [actionError, setActionError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingClaim, setEditingClaim] = useState<ExpenseClaim | null>(null);
  const monthRange = useMemo(() => getCurrentIstMonthRange(), []);
  const [claimType, setClaimType] = useState<ExpenseClaimType>('OUTDOOR_DAY');
  const [expenseDate, setExpenseDate] = useState(() => getCurrentIstMonthRange().today);
  const [outdoorUnits, setOutdoorUnits] = useState('1');
  const [extraMinutes, setExtraMinutes] = useState('60');
  const [holidayDays, setHolidayDays] = useState('1');
  const [holidayMinutes, setHolidayMinutes] = useState('60');
  const [petrolKm, setPetrolKm] = useState('1');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const isOutdoorClaim = claimType === 'OUTDOOR_DAY' || claimType === 'OUTDOOR_NIGHT_STAY';
  const isExtraHoursClaim = claimType === 'EXTRA_HOURS';
  const isHolidayDayClaim = claimType === 'HOLIDAY_DAY';
  const isHolidayHoursClaim = claimType === 'HOLIDAY_HOURS';
  const isPetrolClaim = claimType === 'PETROL_FUEL';
  const parsedPetrolKm = Math.max(0, Number(petrolKm) || 0);
  const computedPetrolAmount = roundToPaise(parsedPetrolKm * PETROL_RATE_PER_KM);
  const effectiveOutdoorUnits = claimType === 'OUTDOOR_DAY' ? 1 : Number(outdoorUnits) || 0;
  const outdoorRate =
    claimType === 'OUTDOOR_NIGHT_STAY'
      ? rules.outstationNightStayRate ?? 500
      : rules.outdoorWorkRatePerDay;
  const computedOutdoorAmount = Math.max(0, effectiveOutdoorUnits * outdoorRate);

  const parsedExtraMinutes = Number(extraMinutes) || 0;
  const computedExtraHours = roundToPaise(parsedExtraMinutes / 60);
  const extraHoursRate = rules.extraHoursRatePerHour ?? 100;
  const computedExtraHoursAmount = roundToPaise(computedExtraHours * extraHoursRate);

  const holidayPeriodDays = getDaysInPeriod((expenseDate || '').slice(0, 7));
  const staffPerDaySalary = roundToPaise((staffProfile?.monthlySalary || 0) / Math.max(1, holidayPeriodDays));
  const holidayMultiplier = rules.holidayWorkingDayMultiplier ?? 1.5;
  const parsedHolidayDays = Math.max(0, Number(holidayDays) || 0);
  const computedHolidayDayAmount = roundToPaise(parsedHolidayDays * staffPerDaySalary * holidayMultiplier);

  const parsedHolidayMinutes = Number(holidayMinutes) || 0;
  const computedHolidayHours = roundToPaise(parsedHolidayMinutes / 60);
  const holidayHourlyRate = rules.holidayHourlyRate ?? 150;
  const computedHolidayHoursAmount = roundToPaise(computedHolidayHours * holidayHourlyRate);

  useEffect(() => {
    if (!staffProfile?.id) return;
    setIsLoading(true);
    Promise.all([
      listExpenseClaims(staffProfile.id),
      getPayrollRules(DEFAULT_PAYROLL_RULES.id).catch(() => null),
    ])
      .then(([claimRows, loadedRules]) => {
        setClaims(claimRows);
        if (loadedRules) setRules(loadedRules);
      })
      .finally(() => setIsLoading(false));
  }, [staffProfile?.id]);

  const counts = useMemo(
    () =>
      claims.reduce(
        (acc, c) => {
          acc[c.status] = (acc[c.status] || 0) + 1;
          return acc;
        },
        { PENDING: 0, HR_APPROVED: 0, APPROVED: 0, REJECTED: 0 } as Record<ExpenseClaimStatus, number>
      ),
    [claims]
  );

  const totals = useMemo(() => {
    let pending = 0;
    let approved = 0;
    for (const c of claims) {
      if (c.status === 'PENDING' || c.status === 'HR_APPROVED') pending += c.amount;
      if (c.status === 'APPROVED') approved += c.amount;
    }
    return { pending: roundToPaise(pending), approved: roundToPaise(approved) };
  }, [claims]);

  const filteredClaims = useMemo(
    () => (statusFilter === 'ALL' ? claims : claims.filter((c) => c.status === statusFilter)),
    [claims, statusFilter]
  );

  function openNewModal() {
    setEditingClaim(null);
    setClaimType('OUTDOOR_DAY');
    setExpenseDate(getCurrentIstMonthRange().today);
    setOutdoorUnits('1');
    setExtraMinutes('60');
    setHolidayDays('1');
    setHolidayMinutes('60');
    setPetrolKm('1');
    setAmount('');
    setDescription('');
    setFormError(null);
    setIsModalOpen(true);
  }

  function openEditModal(claim: ExpenseClaim) {
    setEditingClaim(claim);
    setClaimType(claim.claimType);
    setExpenseDate(claim.expenseDate);
    setDescription(stripAutoPrefix(claim.description));
    setAmount(String(claim.amount));

    if (claim.claimType === 'OUTDOOR_NIGHT_STAY') {
      const m = claim.description.match(/(\d+(?:\.\d+)?)\s*night/i);
      setOutdoorUnits(m ? m[1] : String(Math.max(1, Math.round(claim.amount / (rules.outstationNightStayRate ?? 500)))));
    } else {
      setOutdoorUnits('1');
    }

    if (claim.claimType === 'EXTRA_HOURS') {
      const m = claim.description.match(/(\d+)\s*min/i);
      setExtraMinutes(m ? m[1] : String(Math.max(30, Math.round((claim.amount / (rules.extraHoursRatePerHour ?? 100)) * 60))));
    } else {
      setExtraMinutes('60');
    }

    if (claim.claimType === 'HOLIDAY_DAY') {
      const m = claim.description.match(/(\d+(?:\.\d+)?)\s*day/i);
      setHolidayDays(m ? m[1] : '1');
    } else {
      setHolidayDays('1');
    }

    if (claim.claimType === 'HOLIDAY_HOURS') {
      const m = claim.description.match(/(\d+)\s*min/i);
      setHolidayMinutes(m ? m[1] : String(Math.max(30, Math.round((claim.amount / (rules.holidayHourlyRate ?? 150)) * 60))));
    } else {
      setHolidayMinutes('60');
    }

    if (claim.claimType === 'PETROL_FUEL') {
      const m = claim.description.match(/(\d+(?:\.\d+)?)\s*km/i);
      setPetrolKm(m ? m[1] : String(Math.max(1, roundToPaise(claim.amount / PETROL_RATE_PER_KM))));
    } else {
      setPetrolKm('1');
    }

    setFormError(null);
    setIsModalOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!isDateInCurrentIstMonth(expenseDate)) {
      setFormError(
        `Expense date must be within the current month (${monthRange.firstDate} to ${monthRange.lastDate}).`
      );
      return;
    }
    if (isExtraHoursClaim && parsedExtraMinutes < MIN_EXTRA_MINUTES) {
      setFormError('Minimum 30 minutes (0.5 hr) is required to claim extra hours. Claims below 30 minutes are not allowed.');
      return;
    }
    if (isHolidayHoursClaim && parsedHolidayMinutes < MIN_EXTRA_MINUTES) {
      setFormError('Minimum 30 minutes (0.5 hr) is required to claim holiday work hours.');
      return;
    }
    if (isHolidayDayClaim && parsedHolidayDays <= 0) {
      setFormError('Please enter valid holiday work days (e.g. 0.5 or 1).');
      return;
    }
    if (isPetrolClaim && parsedPetrolKm <= 0) {
      setFormError('Please enter valid distance in KM (minimum 1 km).');
      return;
    }
    const numericAmount = isOutdoorClaim
      ? computedOutdoorAmount
      : isExtraHoursClaim
      ? computedExtraHoursAmount
      : isHolidayDayClaim
      ? computedHolidayDayAmount
      : isHolidayHoursClaim
      ? computedHolidayHoursAmount
      : isPetrolClaim
      ? computedPetrolAmount
      : Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0 || !description.trim()) {
      setFormError('Please enter a valid amount and description.');
      return;
    }

    setSaving(true);
    try {
      const unitsLabel =
        claimType === 'OUTDOOR_DAY'
          ? '1 day'
          : claimType === 'OUTDOOR_NIGHT_STAY'
          ? `${effectiveOutdoorUnits} night(s)`
          : '';
      const finalDescription = isOutdoorClaim
        ? `${unitsLabel} @ ₹${outdoorRate} — ${description.trim()}`
        : isExtraHoursClaim
        ? `${parsedExtraMinutes} min (${computedExtraHours} hr) @ ₹${extraHoursRate}/hr — ${description.trim()}`
        : isHolidayDayClaim
        ? `${parsedHolidayDays} day(s) × ${holidayMultiplier}× (₹${staffPerDaySalary}/day) — ${description.trim()}`
        : isHolidayHoursClaim
        ? `${parsedHolidayMinutes} min (${computedHolidayHours} hr) @ ₹${holidayHourlyRate}/hr — ${description.trim()}`
        : isPetrolClaim
        ? `${parsedPetrolKm} km @ ₹${PETROL_RATE_PER_KM}/km — ${description.trim()}`
        : description.trim();

      if (editingClaim) {
        const updated = await updateExpenseClaim({
          claimId: editingClaim.id,
          claimType,
          expenseDate,
          amount: numericAmount,
          description: finalDescription,
        });
        setClaims((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      } else {
        const created = await submitExpenseClaim({
          claimType,
          expenseDate,
          amount: numericAmount,
          description: finalDescription,
        });
        setClaims((prev) => [created, ...prev]);
      }

      setIsModalOpen(false);
      setEditingClaim(null);
      setFormError(null);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save claim.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(claim: ExpenseClaim) {
    if (!window.confirm(`Delete this ${CLAIM_LABELS[claim.claimType]} claim (${formatIndianCurrency(claim.amount)})?`)) {
      return;
    }
    setActionError(null);
    setDeletingId(claim.id);
    try {
      await deleteExpenseClaim(claim.id);
      setClaims((prev) => prev.filter((c) => c.id !== claim.id));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to delete claim.');
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Expenses & Incentives
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            You can edit or delete claims while they are Pending HR review. Approved claims lock automatically.
          </p>
        </div>
        <button
          type="button"
          onClick={openNewModal}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700"
        >
          <Plus className="w-4 h-4" />
          New Claim
        </button>
      </div>

      {/* Summary & Filter Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <div className="bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] text-slate-500">Pending Review</div>
          <div className="text-lg font-bold font-mono text-amber-600 dark:text-amber-400 mt-0.5">
            {formatIndianCurrency(totals.pending)}
          </div>
          <div className="text-[10px] text-slate-400">{counts.PENDING + counts.HR_APPROVED} claim(s)</div>
        </div>
        <div className="bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] text-slate-500">Total Approved</div>
          <div className="text-lg font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-0.5">
            {formatIndianCurrency(totals.approved)}
          </div>
          <div className="text-[10px] text-slate-400">{counts.APPROVED} claim(s)</div>
        </div>
        <div className="bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <label htmlFor="staff-claim-filter" className="text-[11px] font-medium text-slate-500">
            Filter Status
          </label>
          <select
            id="staff-claim-filter"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | ExpenseClaimStatus)}
            className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-medium"
          >
            <option value="ALL">All ({claims.length})</option>
            <option value="PENDING">Pending HR ({counts.PENDING})</option>
            <option value="HR_APPROVED">HR Approved ({counts.HR_APPROVED})</option>
            <option value="APPROVED">Approved ({counts.APPROVED})</option>
            <option value="REJECTED">Rejected ({counts.REJECTED})</option>
          </select>
        </div>
      </div>

      {actionError && (
        <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300">
          {actionError}
        </div>
      )}

      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-3 px-4 font-semibold">Date</th>
                <th className="py-3 px-4 font-semibold">Category</th>
                <th className="py-3 px-4 font-semibold">Description</th>
                <th className="py-3 px-4 font-semibold text-right">Amount</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">
                    Loading claims...
                  </td>
                </tr>
              ) : filteredClaims.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-400">
                    <IndianRupee className="w-6 h-6 mx-auto mb-2 opacity-40" />
                    {statusFilter === 'ALL'
                      ? 'No expense or incentive claims submitted yet.'
                      : `No claims with status "${STATUS_LABELS[statusFilter]}".`}
                  </td>
                </tr>
              ) : (
                filteredClaims.map((c) => {
                  const canManage = c.status === 'PENDING';
                  return (
                    <tr key={c.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-mono whitespace-nowrap">{c.expenseDate}</td>
                      <td className="py-3 px-4 font-medium">{CLAIM_LABELS[c.claimType]}</td>
                      <td className="py-3 px-4 max-w-xs">{c.description}</td>
                      <td className="py-3 px-4 text-right font-mono font-semibold whitespace-nowrap">
                        {formatIndianCurrency(c.amount)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-medium ${STATUS_STYLES[c.status]}`}>
                          {STATUS_LABELS[c.status]}
                        </span>
                        {c.status === 'REJECTED' && (c.reviewNote || c.hrReviewNote || c.ceoReviewNote) && (
                          <div className="text-[10px] text-rose-500 mt-0.5">
                            {c.ceoReviewNote || c.hrReviewNote || c.reviewNote}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {canManage ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditModal(c)}
                              title="Edit claim"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/40"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              Edit
                            </button>
                            <button
                              type="button"
                              disabled={deletingId === c.id}
                              onClick={() => void handleDelete(c)}
                              title="Delete claim"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              {deletingId === c.id ? '...' : 'Delete'}
                            </button>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                            <Lock className="w-3 h-3" />
                            Locked
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 w-full max-w-md shadow-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {editingClaim ? 'Update Claim' : 'Submit Expense / Incentive Claim'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setIsModalOpen(false);
                  setEditingClaim(null);
                }}
                className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="p-4 space-y-3 text-xs">
              {formError && (
                <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300">
                  {formError}
                </div>
              )}
              <div>
                <label className="block font-medium mb-1">Category *</label>
                <select
                  value={claimType}
                  onChange={(e) => {
                    setClaimType(e.target.value as ExpenseClaimType);
                    setFormError(null);
                  }}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  {Object.entries(CLAIM_LABELS).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Date *</label>
                  <input
                    type="date"
                    required
                    min={monthRange.firstDate}
                    max={monthRange.lastDate}
                    value={expenseDate}
                    onChange={(e) => setExpenseDate(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                  <p className="text-[10px] text-slate-400 mt-0.5">
                    Allowed: {monthRange.firstDate} to {monthRange.lastDate}
                  </p>
                </div>
                {isOutdoorClaim ? (
                  <div>
                    <label className="block font-medium mb-1">
                      {claimType === 'OUTDOOR_NIGHT_STAY' ? 'Nights Stayed *' : 'Outdoor Days (Fixed)'}
                    </label>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      required
                      disabled={claimType === 'OUTDOOR_DAY'}
                      value={claimType === 'OUTDOOR_DAY' ? '1' : outdoorUnits}
                      onChange={(e) => setOutdoorUnits(e.target.value)}
                      className={`w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 ${
                        claimType === 'OUTDOOR_DAY'
                          ? 'bg-slate-100 dark:bg-slate-800/70 text-slate-500 cursor-not-allowed'
                          : 'bg-slate-50 dark:bg-slate-800'
                      }`}
                    />
                  </div>
                ) : isExtraHoursClaim ? (
                  <div>
                    <label className="block font-medium mb-1">Extra Minutes (Min 30) *</label>
                    <input
                      type="number"
                      min={MIN_EXTRA_MINUTES}
                      step="15"
                      required
                      value={extraMinutes}
                      onChange={(e) => {
                        setExtraMinutes(e.target.value);
                        setFormError(null);
                      }}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    />
                  </div>
                ) : isHolidayDayClaim ? (
                  <div>
                    <label className="block font-medium mb-1">Holiday Days (0.5 / 1 / 2) *</label>
                    <input
                      type="number"
                      min="0.5"
                      step="0.5"
                      required
                      value={holidayDays}
                      onChange={(e) => {
                        setHolidayDays(e.target.value);
                        setFormError(null);
                      }}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    />
                  </div>
                ) : isHolidayHoursClaim ? (
                  <div>
                    <label className="block font-medium mb-1">Holiday Minutes (Min 30) *</label>
                    <input
                      type="number"
                      min={MIN_EXTRA_MINUTES}
                      step="15"
                      required
                      value={holidayMinutes}
                      onChange={(e) => {
                        setHolidayMinutes(e.target.value);
                        setFormError(null);
                      }}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    />
                  </div>
                ) : isPetrolClaim ? (
                  <div>
                    <label className="block font-medium mb-1">Distance (KM) *</label>
                    <input
                      type="number"
                      min="1"
                      step="0.5"
                      required
                      value={petrolKm}
                      onChange={(e) => {
                        setPetrolKm(e.target.value);
                        setFormError(null);
                      }}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block font-medium mb-1">Amount *</label>
                    <input
                      type="number"
                      min="1"
                      step="0.01"
                      required
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    />
                  </div>
                )}
              </div>
              {isExtraHoursClaim && (
                <div className="space-y-1.5">
                  <div className="p-2.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-900/60 text-[11px] text-indigo-800 dark:text-indigo-200 flex items-center justify-between">
                    <span>
                      {parsedExtraMinutes} min ({computedExtraHours} hr) × ₹{extraHoursRate}/hr (Auto-added to payroll on approval)
                    </span>
                    <span className="font-bold font-mono">{formatIndianCurrency(computedExtraHoursAmount)}</span>
                  </div>
                  {parsedExtraMinutes > 0 && parsedExtraMinutes < MIN_EXTRA_MINUTES && (
                    <p className="text-[11px] text-rose-600 dark:text-rose-400">
                      Minimum 30 minutes required — claims under 30 minutes are not permitted.
                    </p>
                  )}
                </div>
              )}
              {isOutdoorClaim && (
                <div className="p-2.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-900/60 text-[11px] text-indigo-800 dark:text-indigo-200 flex items-center justify-between">
                  <span>
                    {effectiveOutdoorUnits} {claimType === 'OUTDOOR_NIGHT_STAY' ? 'night(s)' : 'day'} × ₹{outdoorRate} (Auto-added to payroll on approval)
                  </span>
                  <span className="font-bold font-mono">{formatIndianCurrency(computedOutdoorAmount)}</span>
                </div>
              )}
              {isHolidayDayClaim && (
                <div className="p-2.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-900/60 text-[11px] text-indigo-800 dark:text-indigo-200 flex items-center justify-between">
                  <span>
                    {parsedHolidayDays} day(s) × {holidayMultiplier}× (₹{staffPerDaySalary}/day — Auto-added to Holiday Work Days)
                  </span>
                  <span className="font-bold font-mono">{formatIndianCurrency(computedHolidayDayAmount)}</span>
                </div>
              )}
              {isHolidayHoursClaim && (
                <div className="p-2.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-900/60 text-[11px] text-indigo-800 dark:text-indigo-200 flex items-center justify-between">
                  <span>
                    {parsedHolidayMinutes} min ({computedHolidayHours} hr) × ₹{holidayHourlyRate}/hr (Auto-added to Holiday Work Hours)
                  </span>
                  <span className="font-bold font-mono">{formatIndianCurrency(computedHolidayHoursAmount)}</span>
                </div>
              )}
              {isPetrolClaim && (
                <div className="p-2.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-900/60 text-[11px] text-indigo-800 dark:text-indigo-200 flex items-center justify-between">
                  <span>
                    {parsedPetrolKm} km × ₹{PETROL_RATE_PER_KM}/km (Auto-added to Expenses/Incentives on approval)
                  </span>
                  <span className="font-bold font-mono">{formatIndianCurrency(computedPetrolAmount)}</span>
                </div>
              )}
              <div>
                <label className="block font-medium mb-1">Details / Bill Reference *</label>
                <textarea
                  rows={3}
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Trip details, bill number, or telecaller campaign details..."
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsModalOpen(false);
                    setEditingClaim(null);
                  }}
                  className="px-3 py-1.5 rounded-lg font-medium text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-3.5 py-1.5 rounded-lg font-semibold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {saving ? 'Saving...' : editingClaim ? 'Save Changes' : 'Submit Claim'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
