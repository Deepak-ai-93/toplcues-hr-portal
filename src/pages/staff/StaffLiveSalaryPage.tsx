/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Info, RotateCcw, SlidersHorizontal } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { LiveSalaryCard } from '../../components/staff/LiveSalaryCard';
import { getMyLiveSalaryData } from '../../lib/api';
import { useAuth } from '../../lib/authContext';
import {
  computeLiveSalaryEstimate,
  type LiveSalarySimulation,
} from '../../lib/liveSalaryCalculator';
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

  const [simulation, setSimulation] = useState<LiveSalarySimulation>({
    extraLeaveDays: 0,
    extraHours: 0,
    outdoorWorkingDays: 0,
    outstationNightStayDays: 0,
    lateCount: 0,
  });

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
      simulation,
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
    simulation,
  ]);

  const hasSimulation =
    (simulation.extraLeaveDays ?? 0) > 0 ||
    (simulation.extraHours ?? 0) > 0 ||
    (simulation.outdoorWorkingDays ?? 0) > 0 ||
    (simulation.outstationNightStayDays ?? 0) > 0 ||
    (simulation.lateCount ?? 0) > 0;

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

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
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
                <div className="flex justify-between pt-2">
                  <span className="text-slate-600 dark:text-slate-400">
                    Overtime ({estimate.inputs.extraHours} hrs × ₹{rules.extraHoursRatePerHour})
                  </span>
                  <span className="font-mono text-emerald-600">
                    +{formatIndianCurrency(estimate.breakdown.extraHoursPayment)}
                  </span>
                </div>
                <div className="flex justify-between pt-2">
                  <span className="text-slate-600 dark:text-slate-400">
                    Holiday Work ({estimate.inputs.holidayWorkingDays}d + {estimate.inputs.holidayWorkingHours}h)
                  </span>
                  <span className="font-mono text-emerald-600">
                    +{formatIndianCurrency(estimate.breakdown.holidayDayPayment + estimate.breakdown.holidayHourlyPayment)}
                  </span>
                </div>
                <div className="flex justify-between pt-2">
                  <span className="text-slate-600 dark:text-slate-400">
                    Outstation ({estimate.inputs.outdoorWorkingDays}d × ₹{rules.outdoorWorkRatePerDay}) &amp; Night Stay ({estimate.inputs.outstationNightStayDays ?? 0}d × ₹{rules.outstationNightStayRate ?? 500})
                  </span>
                  <span className="font-mono text-emerald-600">
                    +{formatIndianCurrency(estimate.breakdown.outdoorPayment + (estimate.breakdown.outstationNightStayPayment ?? 0))}
                  </span>
                </div>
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

            {/* What-If Simulator */}
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4 text-xs">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <SlidersHorizontal className="w-4 h-4 text-indigo-600" />
                  <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    What-If Salary Simulator
                  </h2>
                </div>
                {hasSimulation && (
                  <button
                    type="button"
                    onClick={() =>
                      setSimulation({
                        extraLeaveDays: 0,
                        extraHours: 0,
                        outdoorWorkingDays: 0,
                        outstationNightStayDays: 0,
                        lateCount: 0,
                      })
                    }
                    className="inline-flex items-center gap-1 text-indigo-600 hover:text-indigo-700 font-medium"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reset
                  </button>
                )}
              </div>
              <p className="text-slate-500 dark:text-slate-400">
                Preview how additional leaves, overtime hours, outstation trips, or late arrivals impact your take-home pay (simulation only, not saved).
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Additional Unpaid Leave Days</label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={simulation.extraLeaveDays ?? 0}
                    onChange={(e) =>
                      setSimulation((s) => ({ ...s, extraLeaveDays: Math.max(0, Number(e.target.value) || 0) }))
                    }
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Extra Overtime Hours (₹{rules.extraHoursRatePerHour}/hr)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={simulation.extraHours ?? 0}
                    onChange={(e) =>
                      setSimulation((s) => ({ ...s, extraHours: Math.max(0, Number(e.target.value) || 0) }))
                    }
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Outstation Full Days (₹{rules.outdoorWorkRatePerDay}/day)</label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={simulation.outdoorWorkingDays ?? 0}
                    onChange={(e) =>
                      setSimulation((s) => ({ ...s, outdoorWorkingDays: Math.max(0, Number(e.target.value) || 0) }))
                    }
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Outstation Night Stay (₹{rules.outstationNightStayRate ?? 500}/day)</label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={simulation.outstationNightStayDays ?? 0}
                    onChange={(e) =>
                      setSimulation((s) => ({ ...s, outstationNightStayDays: Math.max(0, Number(e.target.value) || 0) }))
                    }
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Additional Late Arrivals</label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={simulation.lateCount ?? 0}
                    onChange={(e) =>
                      setSimulation((s) => ({ ...s, lateCount: Math.max(0, Number(e.target.value) || 0) }))
                    }
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
