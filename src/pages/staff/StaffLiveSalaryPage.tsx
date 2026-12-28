/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Info } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { LiveSalaryCard } from '../../components/staff/LiveSalaryCard';
import { getMyLiveSalaryData } from '../../lib/api';
import { useAuth } from '../../lib/authContext';
import { computeLiveSalaryEstimate } from '../../lib/liveSalaryCalculator';
import { DEFAULT_COMPANY_TIMEZONE, getLocalDateAndTime } from '../../lib/leaveRules';
import { DEFAULT_PAYROLL_RULES, formatIndianCurrency, formatKolkataDate, roundToPaise } from '../../lib/payrollCalculator';
import type {
  ExpenseClaim,
  LeaveRequest,
  PayrollPeriod,
  PayrollRecord,
  PayrollRuleConfig,
  SalaryHistoryEntry,
} from '../../types';

const currentMonthKey = () => getLocalDateAndTime(new Date(), DEFAULT_COMPANY_TIMEZONE).date.slice(0, 7);

export const StaffLiveSalaryPage: React.FC = () => {
  const { staffProfile } = useAuth();
  const [month, setMonth] = useState<string>(currentMonthKey());
  const [includePendingLeaves, setIncludePendingLeaves] = useState<boolean>(true);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const [period, setPeriod] = useState<PayrollPeriod | null>(null);
  const [record, setRecord] = useState<PayrollRecord | null>(null);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [expenseClaims, setExpenseClaims] = useState<ExpenseClaim[]>([]);
  const [salaryHistory, setSalaryHistory] = useState<SalaryHistoryEntry[]>([]);
  const [rules, setRules] = useState<PayrollRuleConfig>(DEFAULT_PAYROLL_RULES);

  useEffect(() => {
    if (!staffProfile?.id) return;
    setIsLoading(true);
    getMyLiveSalaryData(staffProfile.id, month)
      .then((data) => {
        setPeriod(data.period);
        setRecord(data.record);
        setLeaveRequests(data.leaveRequests);
        setExpenseClaims(data.expenseClaims);
        setSalaryHistory(data.salaryHistory);
        setRules(data.rules);
      })
      .finally(() => setIsLoading(false));
  }, [staffProfile?.id, month]);

  const estimate = useMemo(() => {
    if (!staffProfile) return null;
    return computeLiveSalaryEstimate({
      staffProfile,
      month,
      rules,
      salaryHistory,
      payrollPeriod: period,
      payrollRecord: record,
      leaveRequests,
      expenseClaims,
      includePendingLeaves,
    });
  }, [
    staffProfile,
    month,
    rules,
    salaryHistory,
    period,
    record,
    leaveRequests,
    expenseClaims,
    includePendingLeaves,
  ]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Live Salary Tracker
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Track your approximate monthly payout in real time and simulate leaves or extra work.
          </p>
        </div>

        <input
          type="month"
          value={month}
          onChange={(e) => setMonth(e.target.value || currentMonthKey())}
          className="text-xs px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
        />
      </div>

      <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
        <Info className="w-4 h-4 shrink-0 mt-0.5" />
        <span>
          This is an approximate real-time estimate based on your leave requests, draft attendance, and approved expense claims. Final payout is confirmed once HR finalizes payroll.
        </span>
      </div>

      {isLoading || !estimate ? (
        <div className="p-8 text-center text-xs text-slate-500">Calculating live salary estimate...</div>
      ) : (
        <>
          <LiveSalaryCard
            estimate={estimate}
            includePendingLeaves={includePendingLeaves}
            onTogglePendingLeaves={setIncludePendingLeaves}
          />

          {/* Breakdown */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-3 text-xs">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Salary Breakdown ({estimate.payrollDays} Days)
              </h2>

              <div className="space-y-2 divide-y divide-slate-100 dark:divide-slate-800">
                <div className="flex justify-between pt-1">
                  <span className="text-slate-600 dark:text-slate-400">
                    Base Monthly Salary (₹{estimate.breakdown.perDaySalary}/day)
                  </span>
                  <span className="font-mono font-semibold">
                    {formatIndianCurrency(estimate.inputs.monthlySalary)}
                  </span>
                </div>
                {(estimate.inputs.extraPayment ?? 0) > 0 && (
                  <div className="flex justify-between pt-2">
                    <span className="text-slate-600 dark:text-slate-400">
                      Extra Payment / Allowance
                    </span>
                    <span className="font-mono text-emerald-600">
                      +{formatIndianCurrency(estimate.inputs.extraPayment ?? 0)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between pt-2">
                  <span className="text-slate-600 dark:text-slate-400">
                    Overtime ({estimate.inputs.extraHours} hrs × ₹{rules.extraHoursRatePerHour})
                  </span>
                  <span className="font-mono text-emerald-600">
                    +{formatIndianCurrency(estimate.breakdown.extraHoursPayment)}
                  </span>
                </div>
                {(estimate.inputs.extraHoursClaim ?? 0) > 0 && (
                  <div className="flex justify-between pt-2">
                    <span className="text-slate-600 dark:text-slate-400">Extra Hours Claim</span>
                    <span className="font-mono text-emerald-600">
                      +{formatIndianCurrency(estimate.inputs.extraHoursClaim ?? 0)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between pt-2">
                  <span className="text-slate-600 dark:text-slate-400">
                    Full Holiday Work ({estimate.inputs.holidayWorkingDays}d × {rules.holidayWorkingDayMultiplier}×)
                  </span>
                  <span className="font-mono text-emerald-600">
                    +{formatIndianCurrency(estimate.breakdown.holidayDayPayment)}
                  </span>
                </div>
                <div className="flex justify-between pt-2">
                  <span className="text-slate-600 dark:text-slate-400">
                    Holiday Hourly Work ({estimate.inputs.holidayWorkingHours}h × ₹{rules.holidayHourlyRate})
                  </span>
                  <span className="font-mono text-emerald-600">
                    +{formatIndianCurrency(estimate.breakdown.holidayHourlyPayment)}
                  </span>
                </div>
                <div className="flex justify-between pt-2">
                  <span className="text-slate-600 dark:text-slate-400">
                    Outdoor Duty ({estimate.inputs.outdoorWorkingDays}d × ₹{rules.outdoorWorkRatePerDay})
                  </span>
                  <span className="font-mono text-emerald-600">
                    +{formatIndianCurrency(estimate.breakdown.outdoorPayment)}
                  </span>
                </div>
                {(estimate.inputs.outstationNightStayDays ?? 0) > 0 && (
                  <div className="flex justify-between pt-2">
                    <span className="text-slate-600 dark:text-slate-400">
                      Outstation Night Stay ({estimate.inputs.outstationNightStayDays ?? 0} nights × ₹{rules.outstationNightStayRate ?? 500})
                    </span>
                    <span className="font-mono text-emerald-600">
                      +{formatIndianCurrency(estimate.breakdown.outstationNightStayPayment ?? 0)}
                    </span>
                  </div>
                )}
                {(estimate.inputs.outdoorClaim ?? 0) > 0 && (
                  <div className="flex justify-between pt-2">
                    <span className="text-slate-600 dark:text-slate-400">Outdoor Claim</span>
                    <span className="font-mono text-emerald-600">
                      +{formatIndianCurrency(estimate.inputs.outdoorClaim ?? 0)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between pt-2">
                  <span className="text-slate-600 dark:text-slate-400">
                    Approved Expense &amp; Incentive Claims
                  </span>
                  <span className="font-mono text-sky-600">
                    +{formatIndianCurrency(estimate.approvedExpensesTotal)}
                  </span>
                </div>
                <div className="flex justify-between pt-2 font-semibold text-emerald-700 dark:text-emerald-400">
                  <span>Total Additions</span>
                  <span className="font-mono">
                    +{formatIndianCurrency(
                      estimate.status === 'LIVE_ESTIMATE'
                        ? roundToPaise(estimate.breakdown.grossAdditions + estimate.approvedExpensesTotal)
                        : estimate.breakdown.grossAdditions
                    )}
                  </span>
                </div>
                <div className="flex justify-between pt-2">
                  <span className="text-slate-600 dark:text-slate-400">
                    LWP ({estimate.inputs.lwpDays}d × ₹{estimate.breakdown.perDaySalary})
                  </span>
                  <span className="font-mono text-rose-600">
                    -{formatIndianCurrency(estimate.breakdown.lwpDeduction)}
                  </span>
                </div>
                {estimate.breakdown.excessCLDeduction > 0 && (
                  <div className="flex justify-between pt-2">
                    <span className="text-slate-600 dark:text-slate-400">
                      Excess CL ({estimate.breakdown.excessCLDays}d beyond {rules.clAllowedPerMonth} allowed)
                    </span>
                    <span className="font-mono text-rose-600">
                      -{formatIndianCurrency(estimate.breakdown.excessCLDeduction)}
                    </span>
                  </div>
                )}
                {estimate.breakdown.extraELDeduction > 0 && (
                  <div className="flex justify-between pt-2">
                    <span className="text-slate-600 dark:text-slate-400">
                      Excess EL ({estimate.breakdown.extraELCount} × {rules.excessELMultiplier}× per-day)
                    </span>
                    <span className="font-mono text-rose-600">
                      -{formatIndianCurrency(estimate.breakdown.extraELDeduction)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between pt-2">
                  <span className="text-slate-600 dark:text-slate-400">
                    Late Arrivals ({estimate.inputs.lateCount} late, {estimate.breakdown.chargeableLateDays}d chg)
                  </span>
                  <span className="font-mono text-rose-600">
                    -{formatIndianCurrency(estimate.breakdown.lateDeduction)}
                  </span>
                </div>
                <div className="flex justify-between pt-2">
                  <span className="text-slate-600 dark:text-slate-400">
                    Early / Hourly Leave ({estimate.inputs.earlyLeaveHours}h × ₹{rules.earlyLeaveRatePerHour})
                  </span>
                  <span className="font-mono text-rose-600">
                    -{formatIndianCurrency(estimate.breakdown.earlyLeaveDeduction)}
                  </span>
                </div>
                <div className="flex justify-between pt-2">
                  <span className="text-slate-600 dark:text-slate-400">
                    Extra Break ({estimate.inputs.extraBreakHours}h × ₹{rules.extraBreakRatePerHour})
                  </span>
                  <span className="font-mono text-rose-600">
                    -{formatIndianCurrency(estimate.breakdown.extraBreakDeduction)}
                  </span>
                </div>
                <div className="flex justify-between pt-2 font-semibold text-rose-700 dark:text-rose-400">
                  <span>Total Deductions</span>
                  <span className="font-mono">
                    -{formatIndianCurrency(estimate.breakdown.totalDeductions)}
                  </span>
                </div>
                <div className="flex justify-between pt-3 font-bold text-sm text-slate-900 dark:text-slate-100">
                  <span>Estimated Total Payout</span>
                  <span className="font-mono">
                    {formatIndianCurrency(estimate.estimatedTotalPayout)}
                  </span>
                </div>
              </div>
            </div>

          {/* Claims submitted for selected month */}
          {(() => {
            const monthClaims = expenseClaims.filter((c) => c.expenseDate.slice(0, 7) === month);
            if (monthClaims.length === 0) return null;
            return (
              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    My Claims ({month})
                  </h2>
                  <span className="text-[11px] text-slate-500">
                    {monthClaims.length} claim{monthClaims.length === 1 ? '' : 's'}
                  </span>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {monthClaims.map((claim) => {
                    const badgeCls =
                      claim.status === 'APPROVED'
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                        : claim.status === 'HR_APPROVED'
                        ? 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300'
                        : claim.status === 'REJECTED'
                        ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300'
                        : 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300';
                    const badgeLbl =
                      claim.status === 'APPROVED'
                        ? 'Approved'
                        : claim.status === 'HR_APPROVED'
                        ? 'HR Approved (Pending CEO)'
                        : claim.status === 'REJECTED'
                        ? 'Rejected'
                        : 'Pending HR';
                    return (
                      <div key={claim.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-800 dark:text-slate-200">
                            {claim.claimType.replace(/_/g, ' ')} · {formatKolkataDate(claim.expenseDate)}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate max-w-md">
                            {claim.description}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                            +{formatIndianCurrency(claim.amount)}
                          </span>
                          <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${badgeCls}`}>
                            {badgeLbl}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}
        </>
      )}
    </div>
  );
};
