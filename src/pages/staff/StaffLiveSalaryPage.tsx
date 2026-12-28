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
import { DEFAULT_PAYROLL_RULES, formatIndianCurrency } from '../../lib/payrollCalculator';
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
                <div className="flex justify-between pt-2">
                  <span className="text-slate-600 dark:text-slate-400">
                    LWP &amp; Excess Leave Deductions (CL: {estimate.inputs.clDays}, EL: {estimate.inputs.elCount}, LWP: {estimate.inputs.lwpDays})
                  </span>
                  <span className="font-mono text-rose-600">
                    -{formatIndianCurrency(
                      estimate.breakdown.lwpDeduction +
                        estimate.breakdown.excessCLDeduction +
                        estimate.breakdown.extraELDeduction
                    )}
                  </span>
                </div>
                <div className="flex justify-between pt-2">
                  <span className="text-slate-600 dark:text-slate-400">
                    Late ({estimate.inputs.lateCount}), Early Leave ({estimate.inputs.earlyLeaveHours}h) &amp; Extra Break ({estimate.inputs.extraBreakHours}h)
                  </span>
                  <span className="font-mono text-rose-600">
                    -{formatIndianCurrency(
                      estimate.breakdown.lateDeduction +
                        estimate.breakdown.earlyLeaveDeduction +
                        estimate.breakdown.extraBreakDeduction
                    )}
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
        </>
      )}
    </div>
  );
};
