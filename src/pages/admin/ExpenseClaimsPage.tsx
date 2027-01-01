/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { CheckCircle2, Clock, IndianRupee, Plus, X, XCircle } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import {
  getPayrollRules,
  listExpenseClaims,
  listStaff,
  reviewExpenseClaim,
  submitExpenseClaim,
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
import type {
  ExpenseClaim,
  ExpenseClaimStatus,
  ExpenseClaimType,
  PayrollRuleConfig,
  StaffProfile,
} from '../../types';

const MIN_EXTRA_MINUTES = 30;
const PETROL_RATE_PER_KM = 5;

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
  OUTDOOR_DAY: 'Outdoor Work (No Night Stay)',
  OUTDOOR_NIGHT_STAY: 'Outdoor Work (Stay Per Night)',
  EXTRA_HOURS: 'Extra Hours / Overtime',
  HOLIDAY_DAY: 'Holiday Work (Full/Half Day)',
  HOLIDAY_HOURS: 'Holiday Work (Hourly)',
  PETROL_FUEL: 'Petrol / Fuel (₹5/km)',
  FOOD: 'Food Expense',
  TELECALLER_INCENTIVE: 'Telecaller Incentive',
  OTHER_EXPENSE: 'Other Expense',
};

export const ExpenseClaimsPage: React.FC = () => {
  const { role } = useAuth();
  const isCeo = role === 'SUPER_ADMIN';
  const isHr = role === 'HR';
  const [claims, setClaims] = useState<ExpenseClaim[]>([]);
  const [staffList, setStaffList] = useState<StaffProfile[]>([]);
  const [rules, setRules] = useState<PayrollRuleConfig>(DEFAULT_PAYROLL_RULES);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'ALL' | ExpenseClaimStatus>('HR_APPROVED');

  // On-behalf claim submission modal (HR / CEO)
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedStaffId, setSelectedStaffId] = useState('');
  const [claimType, setClaimType] = useState<ExpenseClaimType>('OUTDOOR_DAY');
  const monthRange = useMemo(() => getCurrentIstMonthRange(), []);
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

  const selectedStaffObj = useMemo(
    () => staffList.find((s) => s.id === selectedStaffId),
    [selectedStaffId, staffList]
  );
  const holidayPeriodDays = getDaysInPeriod((expenseDate || '').slice(0, 7));
  const selectedPerDaySalary = roundToPaise(
    (selectedStaffObj?.monthlySalary || 0) / Math.max(1, holidayPeriodDays)
  );
  const holidayMultiplier = rules.holidayWorkingDayMultiplier ?? 1.5;
  const parsedHolidayDays = Math.max(0, Number(holidayDays) || 0);
  const computedHolidayDayAmount = roundToPaise(
    parsedHolidayDays * selectedPerDaySalary * holidayMultiplier
  );

  const parsedHolidayMinutes = Number(holidayMinutes) || 0;
  const computedHolidayHours = roundToPaise(parsedHolidayMinutes / 60);
  const holidayHourlyRate = rules.holidayHourlyRate ?? 150;
  const computedHolidayHoursAmount = roundToPaise(computedHolidayHours * holidayHourlyRate);

  useEffect(() => {
    setIsLoading(true);
    setLoadError(null);
    Promise.all([
      listExpenseClaims(),
      listStaff(),
      getPayrollRules(DEFAULT_PAYROLL_RULES.id).catch(() => null),
    ])
      .then(([claimRows, staffRows, loadedRules]) => {
        setClaims(claimRows);
        setStaffList(staffRows);
        if (loadedRules) setRules(loadedRules);
      })
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : 'Failed to load expense claims.');
      })
      .finally(() => setIsLoading(false));
  }, []);

  const activeStaff = useMemo(
    () => staffList.filter((s) => s.status === 'Active'),
    [staffList]
  );

  async function handleSubmitOnBehalf(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!selectedStaffId) {
      setFormError('Please select an active staff member.');
      return;
    }
    if (isExtraHoursClaim && parsedExtraMinutes < MIN_EXTRA_MINUTES) {
      setFormError('Minimum 30 minutes (0.5 hr) is required to claim extra hours.');
      return;
    }
    if (isHolidayHoursClaim && parsedHolidayMinutes < MIN_EXTRA_MINUTES) {
      setFormError('Minimum 30 minutes (0.5 hr) is required to claim holiday work hours.');
      return;
    }
    if (!isDateInCurrentIstMonth(expenseDate)) {
      setFormError(
        `Expense date must be within the current month (${monthRange.firstDate} to ${monthRange.lastDate}).`
      );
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
        ? `${parsedHolidayDays} day(s) × ${holidayMultiplier}× (₹${selectedPerDaySalary}/day) — ${description.trim()}`
        : isHolidayHoursClaim
        ? `${parsedHolidayMinutes} min (${computedHolidayHours} hr) @ ₹${holidayHourlyRate}/hr — ${description.trim()}`
        : isPetrolClaim
        ? `${parsedPetrolKm} km @ ₹${PETROL_RATE_PER_KM}/km — ${description.trim()}`
        : description.trim();
      const created = await submitExpenseClaim({
        claimType,
        expenseDate,
        amount: numericAmount,
        description: finalDescription,
        staffId: selectedStaffId,
      });
      setClaims((prev) => [created, ...prev]);
      setIsModalOpen(false);
      setSelectedStaffId('');
      setOutdoorUnits('1');
      setExtraMinutes('60');
      setHolidayDays('1');
      setHolidayMinutes('60');
      setPetrolKm('1');
      setAmount('');
      setDescription('');
      setFormError(null);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to submit claim.');
    } finally {
      setSaving(false);
    }
  }

  const staffById = useMemo(() => new Map(staffList.map((s) => [s.id, s])), [staffList]);

  const statusCounts = useMemo(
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

  const filteredClaims = useMemo(
    () => (statusFilter === 'ALL' ? claims : claims.filter((c) => c.status === statusFilter)),
    [claims, statusFilter]
  );

  async function handleReview(id: string, decision: 'APPROVE' | 'REJECT') {
    let note: string | undefined;
    if (decision === 'REJECT') {
      const promptValue = window.prompt('Enter rejection reason (optional):');
      if (promptValue === null) return;
      note = promptValue.trim() || undefined;
    }
    setReviewingId(id);
    try {
      const updated = await reviewExpenseClaim(id, decision, note);
      setClaims((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to update claim.');
    } finally {
      setReviewingId(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Expenses & Incentives
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Two-step approval: HR reviews first, then CEO final approval. Approved outdoor work, extra hours, holiday day, and holiday hours claims are automatically added to payroll.
          </p>
        </div>
        {(isHr || isCeo) && (
          <button
            type="button"
            onClick={() => {
              setFormError(null);
              if (!selectedStaffId && activeStaff.length > 0) {
                setSelectedStaffId(activeStaff[0].id);
              }
              setIsModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700"
          >
            <Plus className="w-4 h-4" />
            New Claim (On Behalf)
          </button>
        )}
      </div>

      {loadError && (
        <div className="p-3 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
          {loadError}
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => setStatusFilter('PENDING')}
          className={`text-left bg-white dark:bg-slate-900 p-4 rounded-xl border transition-colors ${
            statusFilter === 'PENDING'
              ? 'border-amber-400 dark:border-amber-600 ring-1 ring-amber-400/40'
              : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
          }`}
        >
          <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-amber-500" /> Pending HR
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {statusCounts.PENDING}
          </div>
        </button>
        <button
          type="button"
          onClick={() => setStatusFilter('HR_APPROVED')}
          className={`text-left bg-white dark:bg-slate-900 p-4 rounded-xl border transition-colors ${
            statusFilter === 'HR_APPROVED'
              ? 'border-sky-400 dark:border-sky-600 ring-1 ring-sky-400/40'
              : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
          }`}
        >
          <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-sky-500" /> HR Approved (Pending CEO)
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {statusCounts.HR_APPROVED}
          </div>
        </button>
        <button
          type="button"
          onClick={() => setStatusFilter('APPROVED')}
          className={`text-left bg-white dark:bg-slate-900 p-4 rounded-xl border transition-colors ${
            statusFilter === 'APPROVED'
              ? 'border-emerald-400 dark:border-emerald-600 ring-1 ring-emerald-400/40'
              : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
          }`}
        >
          <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" /> Approved
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {statusCounts.APPROVED}
          </div>
        </button>
        <button
          type="button"
          onClick={() => setStatusFilter('REJECTED')}
          className={`text-left bg-white dark:bg-slate-900 p-4 rounded-xl border transition-colors ${
            statusFilter === 'REJECTED'
              ? 'border-rose-400 dark:border-rose-600 ring-1 ring-rose-400/40'
              : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
          }`}
        >
          <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <XCircle className="w-3.5 h-3.5 text-rose-500" /> Rejected
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {statusCounts.REJECTED}
          </div>
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
        <div className="text-xs text-slate-500 dark:text-slate-400">
          Showing <span className="font-semibold text-slate-800 dark:text-slate-200">{filteredClaims.length}</span> of{' '}
          <span className="font-semibold text-slate-800 dark:text-slate-200">{claims.length}</span> claims
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="expense-status-filter" className="text-xs font-medium text-slate-600 dark:text-slate-300">
            Status:
          </label>
          <select
            id="expense-status-filter"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | ExpenseClaimStatus)}
            className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium"
          >
            <option value="HR_APPROVED">HR Approved (Pending CEO) ({statusCounts.HR_APPROVED})</option>
            <option value="PENDING">Pending HR ({statusCounts.PENDING})</option>
            <option value="APPROVED">Approved ({statusCounts.APPROVED})</option>
            <option value="REJECTED">Rejected ({statusCounts.REJECTED})</option>
            <option value="ALL">All Statuses ({claims.length})</option>
          </select>
          {statusFilter !== 'ALL' && (
            <button
              type="button"
              onClick={() => setStatusFilter('ALL')}
              className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline px-1.5"
            >
              Show All
            </button>
          )}
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-3 px-4 font-semibold">Employee</th>
                <th className="py-3 px-4 font-semibold">Date</th>
                <th className="py-3 px-4 font-semibold">Category</th>
                <th className="py-3 px-4 font-semibold">Description</th>
                <th className="py-3 px-4 font-semibold text-right">Amount</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    Loading claims...
                  </td>
                </tr>
              ) : filteredClaims.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-400">
                    <IndianRupee className="w-6 h-6 mx-auto mb-2 opacity-40" />
                    <div>
                      {statusFilter === 'ALL'
                        ? 'No expense or incentive claims found.'
                        : `No claims with status "${STATUS_LABELS[statusFilter]}".`}
                    </div>
                    {statusFilter !== 'ALL' && claims.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setStatusFilter('ALL')}
                        className="mt-2 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                      >
                        Show all {claims.length} claims
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                filteredClaims.map((c) => {
                  const staff = staffById.get(c.staffId);
                  return (
                    <tr key={c.id}>
                      <td className="py-3 px-4 font-semibold">
                        {staff?.fullName || c.staffId}
                      </td>
                      <td className="py-3 px-4 font-mono">{c.expenseDate}</td>
                      <td className="py-3 px-4">{CLAIM_LABELS[c.claimType]}</td>
                      <td className="py-3 px-4 max-w-xs truncate">{c.description}</td>
                      <td className="py-3 px-4 text-right font-mono font-semibold">
                        {formatIndianCurrency(c.amount)}
                      </td>
                      <td className="py-3 px-4">
                        <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-medium ${STATUS_STYLES[c.status]}`}>
                          {STATUS_LABELS[c.status]}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        {(c.status === 'PENDING' && isHr) || (c.status === 'HR_APPROVED' && isCeo) ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={reviewingId === c.id}
                              onClick={() => void handleReview(c.id, 'APPROVE')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              {reviewingId === c.id
                                ? 'Saving...'
                                : isCeo
                                ? 'Final Approve'
                                : 'Approve (HR)'}
                            </button>
                            <button
                              type="button"
                              disabled={reviewingId === c.id}
                              onClick={() => void handleReview(c.id, 'REJECT')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-50"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              Reject
                            </button>
                          </div>
                        ) : c.status === 'PENDING' && isCeo ? (
                          <span className="text-[11px] text-amber-600 font-medium">Awaiting HR</span>
                        ) : c.status === 'HR_APPROVED' && isHr ? (
                          <span className="text-[11px] text-sky-600 font-medium">Awaiting CEO</span>
                        ) : (
                          <span className="text-slate-400">Reviewed</span>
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
                Submit Claim on Behalf of Staff
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmitOnBehalf} className="p-4 space-y-3 text-xs">
              {formError && (
                <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300">
                  {formError}
                </div>
              )}
              <div>
                <label className="block font-medium mb-1">Employee *</label>
                <select
                  required
                  value={selectedStaffId}
                  onChange={(e) => setSelectedStaffId(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  <option value="">Select active employee...</option>
                  {activeStaff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.fullName} ({s.employeeCode})
                    </option>
                  ))}
                </select>
              </div>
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
                <div className="p-2.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-900/60 text-[11px] text-indigo-800 dark:text-indigo-200 flex items-center justify-between">
                  <span>
                    {parsedExtraMinutes} min ({computedExtraHours} hr) × ₹{extraHoursRate}/hr (Auto-added on CEO approval)
                  </span>
                  <span className="font-bold font-mono">{formatIndianCurrency(computedExtraHoursAmount)}</span>
                </div>
              )}
              {isOutdoorClaim && (
                <div className="p-2.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-900/60 text-[11px] text-indigo-800 dark:text-indigo-200 flex items-center justify-between">
                  <span>
                    {effectiveOutdoorUnits} {claimType === 'OUTDOOR_NIGHT_STAY' ? 'night(s)' : 'day'} × ₹{outdoorRate} (Auto-added on CEO approval)
                  </span>
                  <span className="font-bold font-mono">{formatIndianCurrency(computedOutdoorAmount)}</span>
                </div>
              )}
              {isHolidayDayClaim && (
                <div className="p-2.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-900/60 text-[11px] text-indigo-800 dark:text-indigo-200 flex items-center justify-between">
                  <span>
                    {parsedHolidayDays} day(s) × {holidayMultiplier}× (₹{selectedPerDaySalary}/day — Auto-added to Holiday Work Days)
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
                  placeholder="Trip details, extra work reason, bill number..."
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-3 py-1.5 rounded-lg font-medium text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-3.5 py-1.5 rounded-lg font-semibold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {saving ? 'Submitting...' : 'Submit Claim'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
