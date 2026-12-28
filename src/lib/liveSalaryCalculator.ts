/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  ExpenseClaim,
  LeaveBalance,
  LeaveRequest,
  PayrollCalculationBreakdown,
  PayrollInputFields,
  PayrollPeriod,
  PayrollRecord,
  PayrollRuleConfig,
  SalaryHistoryEntry,
  StaffProfile,
} from '../types';
import { summarizeLeaveBalance } from './leaveRules';
import {
  buildPeriodSalarySegments,
  calculatePayroll,
  DEFAULT_PAYROLL_RULES,
  getDaysInPeriod,
  roundToPaise,
} from './payrollCalculator';

export type LiveSalaryStatus = 'LIVE_ESTIMATE' | 'DRAFT_PAYROLL' | 'FINALIZED';

export interface LiveSalarySimulation {
  extraLeaveDays?: number;
  extraHours?: number;
  outdoorWorkingDays?: number;
  outstationNightStayDays?: number;
  lateCount?: number;
}

export interface LiveSalaryEstimate {
  month: string;
  payrollDays: number;
  status: LiveSalaryStatus;
  inputs: PayrollInputFields;
  breakdown: PayrollCalculationBreakdown;
  approvedExpensesTotal: number;
  estimatedTotalPayout: number;
  leaveSummary: LeaveBalance;
  pendingLeavesIncludedCount: number;
}

export interface ComputeLiveSalaryParams {
  staffProfile: Pick<StaffProfile, 'id' | 'monthlySalary'>;
  month: string; // YYYY-MM
  rules?: PayrollRuleConfig | null;
  salaryHistory?: SalaryHistoryEntry[];
  payrollPeriod?: PayrollPeriod | null;
  payrollRecord?: PayrollRecord | null;
  leaveRequests?: LeaveRequest[];
  expenseClaims?: ExpenseClaim[];
  includePendingLeaves?: boolean;
  simulation?: LiveSalarySimulation;
}

export function computeLiveSalaryEstimate(params: ComputeLiveSalaryParams): LiveSalaryEstimate {
  const {
    staffProfile,
    month,
    rules: rawRules,
    salaryHistory = [],
    payrollPeriod,
    payrollRecord,
    leaveRequests = [],
    expenseClaims = [],
    includePendingLeaves = false,
    simulation,
  } = params;

  const rules = rawRules ?? DEFAULT_PAYROLL_RULES;
  const payrollDays = payrollPeriod?.daysInMonth || payrollRecord?.payrollDays || getDaysInPeriod(month);

  const isFinalized =
    Boolean(payrollRecord) &&
    (payrollPeriod?.status === 'Finalized' ||
      payrollPeriod?.status === 'Published' ||
      payrollPeriod?.status === 'Closed');

  const status: LiveSalaryStatus = isFinalized
    ? 'FINALIZED'
    : payrollRecord
    ? 'DRAFT_PAYROLL'
    : 'LIVE_ESTIMATE';

  const monthLeaves = leaveRequests.filter((req) => req.leaveMonth === month);
  const effectiveLeaves = monthLeaves.filter(
    (req) =>
      req.status === 'APPROVED' ||
      (includePendingLeaves && (req.status === 'PENDING' || req.status === 'HR_APPROVED'))
  );
  const pendingLeavesIncludedCount = includePendingLeaves
    ? monthLeaves.filter((req) => req.status === 'PENDING' || req.status === 'HR_APPROVED').length
    : 0;

  const leaveSummary = summarizeLeaveBalance(effectiveLeaves, rules, month);

  const salarySegments =
    payrollRecord?.salarySegments && payrollRecord.salarySegments.length > 0
      ? payrollRecord.salarySegments
      : buildPeriodSalarySegments(salaryHistory, month, payrollDays, staffProfile.monthlySalary);

  const simExtraLeaves = Math.max(0, Number(simulation?.extraLeaveDays ?? 0) || 0);
  const simExtraHours = Math.max(0, Number(simulation?.extraHours ?? 0) || 0);
  const simOutdoorDays = Math.max(0, Number(simulation?.outdoorWorkingDays ?? 0) || 0);
  const simNightStayDays = Math.max(0, Number(simulation?.outstationNightStayDays ?? 0) || 0);
  const simLateCount = Math.max(0, Number(simulation?.lateCount ?? 0) || 0);

  const clDays = isFinalized ? payrollRecord!.clDays : leaveSummary.clDays;
  const elCount = isFinalized ? payrollRecord!.elCount : leaveSummary.elDays;
  const lwpDays = (isFinalized ? payrollRecord!.lwpDays : leaveSummary.lwpDays) + simExtraLeaves;

  const hourlyLeavesToAdd = isFinalized
    ? 0
    : monthLeaves
        .filter(
          (req) =>
            req.leaveDuration === 'HOURLY' &&
            (payrollRecord
              ? includePendingLeaves && (req.status === 'PENDING' || req.status === 'HR_APPROVED')
              : req.status === 'APPROVED' ||
                (includePendingLeaves && (req.status === 'PENDING' || req.status === 'HR_APPROVED')))
        )
        .reduce((sum, req) => sum + (Number(req.leaveHours) || 0), 0);

  const approvedExpenseClaimsFromList = roundToPaise(
    expenseClaims
      .filter((c) => c.status === 'APPROVED' && c.expenseDate.slice(0, 7) === month)
      .reduce((sum, c) => sum + (Number(c.amount) || 0), 0)
  );

  // Reimbursement/incentive claims that map into expenseClaimsTotal (excludes unit-synced OT/Outdoor/Holiday claims)
  const approvedReimbursementsOnly = roundToPaise(
    expenseClaims
      .filter(
        (c) =>
          c.status === 'APPROVED' &&
          c.expenseDate.slice(0, 7) === month &&
          (c.claimType === 'PETROL_FUEL' ||
            c.claimType === 'FOOD' ||
            c.claimType === 'TELECALLER_INCENTIVE' ||
            c.claimType === 'OTHER_EXPENSE')
      )
      .reduce((sum, c) => sum + (Number(c.amount) || 0), 0)
  );

  // Avoid double-counting claims already synced into payrollRecord columns.
  // For mutable drafts, still reflect newly approved reimbursements if the draft row is behind (matches PayrollEntryPage).
  const hasSyncedPayroll = Boolean(payrollRecord);
  const effectiveExpenseClaimsTotal = hasSyncedPayroll
    ? isFinalized
      ? roundToPaise(payrollRecord?.expenseClaimsTotal ?? 0)
      : roundToPaise(Math.max(payrollRecord?.expenseClaimsTotal ?? 0, approvedReimbursementsOnly))
    : 0;
  const unsyncedReimbursements = hasSyncedPayroll
    ? 0
    : approvedExpenseClaimsFromList;

  const inputs: PayrollInputFields = {
    monthlySalary: payrollRecord?.monthlySalary ?? staffProfile.monthlySalary,
    salarySegments,
    lwpDays,
    clDays,
    elCount,
    lateCount: (payrollRecord?.lateCount ?? 0) + simLateCount,
    extraBreakHours: payrollRecord?.extraBreakHours ?? 0,
    earlyLeaveHours: roundToPaise((payrollRecord?.earlyLeaveHours ?? 0) + hourlyLeavesToAdd),
    extraPayment: payrollRecord?.extraPayment ?? 0,
    extraHours: (payrollRecord?.extraHours ?? 0) + simExtraHours,
    extraHoursClaim: payrollRecord?.extraHoursClaim ?? 0,
    holidayWorkingDays: payrollRecord?.holidayWorkingDays ?? 0,
    outdoorWorkingDays: (payrollRecord?.outdoorWorkingDays ?? 0) + simOutdoorDays,
    outstationNightStayDays: (payrollRecord?.outstationNightStayDays ?? 0) + simNightStayDays,
    outdoorClaim: payrollRecord?.outdoorClaim ?? 0,
    holidayWorkingHours: payrollRecord?.holidayWorkingHours ?? 0,
    expenseClaimsTotal: effectiveExpenseClaimsTotal,
  };

  const breakdown = calculatePayroll(inputs, payrollDays, rules);

  const approvedExpensesTotal = hasSyncedPayroll
    ? effectiveExpenseClaimsTotal
    : unsyncedReimbursements;

  const estimatedTotalPayout = hasSyncedPayroll
    ? breakdown.netSalary
    : roundToPaise(breakdown.netSalary + approvedExpensesTotal);

  return {
    month,
    payrollDays,
    status,
    inputs,
    breakdown,
    approvedExpensesTotal,
    estimatedTotalPayout,
    leaveSummary,
    pendingLeavesIncludedCount,
  };
}
