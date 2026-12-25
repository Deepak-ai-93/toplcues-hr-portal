/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { IndianRupee, Plus, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { getPayrollRules, listExpenseClaims, submitExpenseClaim } from '../../lib/api';
import { useAuth } from '../../lib/authContext';
import { DEFAULT_PAYROLL_RULES, formatIndianCurrency, getDaysInPeriod, roundToPaise } from '../../lib/payrollCalculator';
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
  PETROL_FUEL: 'Petrol / Fuel Reimbursement',
  FOOD: 'Food Expense',
  TELECALLER_INCENTIVE: 'Telecaller Incentive',
  OTHER_EXPENSE: 'Other Work Expense',
};

const MIN_EXTRA_MINUTES = 30;

export const StaffExpenseClaimsPage: React.FC = () => {
  const { staffProfile } = useAuth();
  const [claims, setClaims] = useState<ExpenseClaim[]>([]);
  const [rules, setRules] = useState<PayrollRuleConfig>(DEFAULT_PAYROLL_RULES);
  const [isLoading, setIsLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [claimType, setClaimType] = useState<ExpenseClaimType>('OUTDOOR_DAY');
  const [expenseDate, setExpenseDate] = useState(new Date().toISOString().slice(0, 10));
  const [outdoorUnits, setOutdoorUnits] = useState('1');
  const [extraMinutes, setExtraMinutes] = useState('60');
  const [holidayDays, setHolidayDays] = useState('1');
  const [holidayMinutes, setHolidayMinutes] = useState('60');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const isOutdoorClaim = claimType === 'OUTDOOR_DAY' || claimType === 'OUTDOOR_NIGHT_STAY';
  const isExtraHoursClaim = claimType === 'EXTRA_HOURS';
  const isHolidayDayClaim = claimType === 'HOLIDAY_DAY';
  const isHolidayHoursClaim = claimType === 'HOLIDAY_HOURS';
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

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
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
    const numericAmount = isOutdoorClaim
      ? computedOutdoorAmount
      : isExtraHoursClaim
      ? computedExtraHoursAmount
      : isHolidayDayClaim
      ? computedHolidayDayAmount
      : isHolidayHoursClaim
      ? computedHolidayHoursAmount
      : Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0 || !description.trim()) return;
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
        : description.trim();
      const created = await submitExpenseClaim({
        claimType,
        expenseDate,
        amount: numericAmount,
        description: finalDescription,
      });
      setClaims((prev) => [created, ...prev]);
      setIsModalOpen(false);
      setOutdoorUnits('1');
      setExtraMinutes('60');
      setHolidayDays('1');
      setHolidayMinutes('60');
      setAmount('');
      setDescription('');
      setFormError(null);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to submit claim.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Expenses & Incentives
          </h1>
        </div>
        <button
          type="button"
          onClick={() => setIsModalOpen(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700"
        >
          <Plus className="w-4 h-4" />
          New Claim
        </button>
      </div>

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
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {isLoading ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400">
                    Loading claims...
                  </td>
                </tr>
              ) : claims.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-slate-400">
                    <IndianRupee className="w-6 h-6 mx-auto mb-2 opacity-40" />
                    No expense or incentive claims submitted yet.
                  </td>
                </tr>
              ) : (
                claims.map((c) => (
                  <tr key={c.id}>
                    <td className="py-3 px-4 font-mono">{c.expenseDate}</td>
                    <td className="py-3 px-4 font-medium">{CLAIM_LABELS[c.claimType]}</td>
                    <td className="py-3 px-4">{c.description}</td>
                    <td className="py-3 px-4 text-right font-mono font-semibold">
                      {formatIndianCurrency(c.amount)}
                    </td>
                    <td className="py-3 px-4">
                      <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-medium ${STATUS_STYLES[c.status]}`}>
                        {STATUS_LABELS[c.status]}
                      </span>
                    </td>
                  </tr>
                ))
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
                Submit Expense / Incentive Claim
              </h3>
              <button type="button" onClick={() => setIsModalOpen(false)} className="p-1 rounded hover:bg-slate-100">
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
                    value={expenseDate}
                    onChange={(e) => setExpenseDate(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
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
                  onClick={() => setIsModalOpen(false)}
                  className="px-3 py-1.5 rounded-lg font-medium text-slate-600 hover:bg-slate-100"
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
