/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ArrowRight, Calculator, Eye, EyeOff, TrendingUp } from 'lucide-react';
import React from 'react';
import type { LiveSalaryEstimate } from '../../lib/liveSalaryCalculator';
import { formatIndianCurrency, roundToPaise } from '../../lib/payrollCalculator';

interface LiveSalaryCardProps {
  estimate: LiveSalaryEstimate;
  includePendingLeaves: boolean;
  onTogglePendingLeaves: (checked: boolean) => void;
  onOpenBreakdown?: () => void;
  salaryVisible?: boolean;
  onToggleSalaryVisibility?: () => void;
}

const STATUS_BADGE: Record<LiveSalaryEstimate['status'], { label: string; style: string }> = {
  LIVE_ESTIMATE: {
    label: 'Live Estimate',
    style: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300',
  },
  DRAFT_PAYROLL: {
    label: 'Draft Payroll Synced',
    style: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  },
  FINALIZED: {
    label: 'Finalized Official',
    style: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
  },
};

export const LiveSalaryCard: React.FC<LiveSalaryCardProps> = ({
  estimate,
  includePendingLeaves,
  onTogglePendingLeaves,
  onOpenBreakdown,
  salaryVisible = true,
  onToggleSalaryVisibility,
}) => {
  const badge = STATUS_BADGE[estimate.status];
  const baseSalary = estimate.inputs.monthlySalary;
  // When synced from a payroll record, breakdown.grossAdditions already includes approvedExpensesTotal
  const hasSyncedPayroll = estimate.status !== 'LIVE_ESTIMATE';
  const extraWorkAdditions = hasSyncedPayroll
    ? roundToPaise(Math.max(0, estimate.breakdown.grossAdditions - estimate.approvedExpensesTotal))
    : estimate.breakdown.grossAdditions;
  const formatAmount = (amount: number, prefix = '') =>
    salaryVisible ? `${prefix}${formatIndianCurrency(amount)}` : '₹ ••••••';

  return (
    <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Live Approximate Salary ({estimate.month})
            </h2>
            <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${badge.style}`}>
              {badge.label}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Real-time estimate based on your base salary, leaves, attendance, extra work, and approved claims.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {onToggleSalaryVisibility && (
            <button
              type="button"
              onClick={onToggleSalaryVisibility}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 rounded-lg hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition-colors"
              aria-pressed={salaryVisible}
            >
              {salaryVisible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{salaryVisible ? 'Hide' : 'View'}</span>
            </button>
          )}
          <div className="text-right">
            <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
              Estimated Take-Home
            </div>
            <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
              {formatAmount(estimate.estimatedTotalPayout)}
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800">
          <div className="text-slate-500 dark:text-slate-400">Base Salary</div>
          <div className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
            {formatAmount(baseSalary)}
          </div>
        </div>
        <div className="p-3 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900">
          <div className="text-emerald-700 dark:text-emerald-300">Extra Work &amp; OT</div>
          <div className="font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums mt-0.5">
            {formatAmount(extraWorkAdditions, '+')}
          </div>
        </div>
        <div className="p-3 rounded-lg bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-900">
          <div className="text-sky-700 dark:text-sky-300">Approved Claims</div>
          <div className="font-semibold text-sky-700 dark:text-sky-300 tabular-nums mt-0.5">
            {formatAmount(estimate.approvedExpensesTotal, '+')}
          </div>
        </div>
        <div className="p-3 rounded-lg bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900">
          <div className="text-rose-700 dark:text-rose-300">Deductions</div>
          <div className="font-semibold text-rose-700 dark:text-rose-300 tabular-nums mt-0.5">
            {formatAmount(estimate.breakdown.totalDeductions, '-')}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-slate-100 dark:border-slate-800 text-xs">
        <label className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={includePendingLeaves}
            onChange={(e) => onTogglePendingLeaves(e.target.checked)}
            className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
          />
          <span>
            Include pending leaves in estimate
            {estimate.pendingLeavesIncludedCount > 0 ? ` (${estimate.pendingLeavesIncludedCount})` : ''}
          </span>
        </label>

        {onOpenBreakdown && (
          <button
            type="button"
            onClick={onOpenBreakdown}
            className="inline-flex items-center gap-1.5 font-semibold text-indigo-600 hover:text-indigo-700 dark:text-indigo-400"
          >
            <Calculator className="w-3.5 h-3.5" />
            <span>View Breakdown &amp; Simulator</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
};
