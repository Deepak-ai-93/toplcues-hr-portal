/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  AlertCircle,
  Calculator,
  Calendar,
  Check,
  CheckCircle,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  Eye,
  FileCheck,
  Lock,
  Mail,
  RefreshCw,
  Save,
  Send,
  Unlock
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { CompanySettings, ExpenseClaim, LeaveRequest, PayrollCalculationBreakdown, PayrollPeriod, PayrollRecord, PayrollRuleConfig, StaffProfile, TermsVersion } from '../../types';
import {
  calculateStaffPointsForPeriod,
  getActivePayrollExport,
  getCompanySettings,
  getLatestPublishedTerms,
  getPayrollPeriod,
  getPayrollRules,
  getTerm,
  listExpenseClaims,
  listLeaveRequests,
  listPayrollPeriods,
  listPayrollRecords,
  listStaff,
  reopenPayrollPeriod,
  savePayrollPeriod,
  savePayrollRecords,
  saveSalarySlip,
  updatePayrollPeriod,
  updatePayrollRecord
} from '../../lib/api';
import { subscribeToExpenseClaims, subscribeToLeaveRequests } from '../../lib/notificationService';
import { logAuditEvent } from '../../lib/auditLogger';
import { queueOrSendSalarySlipEmail } from '../../lib/emailService';
import { generateSalarySlipPDF, getSalarySlipFileName } from '../../lib/pdfGenerator';
import {
  buildPayrollPeriodOptions,
  calculatePayroll,
  computeDailyExtraBreakMinutes,
  DEFAULT_PAYROLL_RULES,
  formatIndianCurrency,
  getCurrentIstPeriodId,
  getDaysInPeriod,
  minutesToDecimalHours,
  roundToPaise
} from '../../lib/payrollCalculator';
import { useAuth } from '../../lib/authContext';
import { DecimalInput } from '../../components/DecimalInput';

export const PayrollEntryPage: React.FC = () => {
  const { userProfile, role } = useAuth();
  const isSuperAdmin = role === 'SUPER_ADMIN';

  const [periodId, setPeriodId] = useState<string>(() => getCurrentIstPeriodId());
  const [knownPeriodIds, setKnownPeriodIds] = useState<string[]>([]);
  const [payrollTab, setPayrollTab] = useState<'current' | 'old'>('current');
  const [period, setPeriod] = useState<PayrollPeriod | null>(null);
  const [records, setRecords] = useState<PayrollRecord[]>([]);
  const [oldStaffRecords, setOldStaffRecords] = useState<PayrollRecord[]>([]);
  const [oldStaffList, setOldStaffList] = useState<StaffProfile[]>([]);
  const [staffList, setStaffList] = useState<StaffProfile[]>([]);
  const [companySettings, setCompanySettings] = useState<CompanySettings | null>(null);
  const [terms, setTerms] = useState<TermsVersion | null>(null);
  const [rules, setRules] = useState<PayrollRuleConfig>(DEFAULT_PAYROLL_RULES);

  const [loading, setLoading] = useState<boolean>(true);
  const [claimSummaryByStaff, setClaimSummaryByStaff] = useState<
    Record<
      string,
      {
        extraApproved: number;
        extraPending: number;
        outdoorDayApproved: number;
        outdoorDayPending: number;
        outdoorNightApproved: number;
        outdoorNightPending: number;
        holidayDayApproved: number;
        holidayDayPending: number;
        holidayHoursApproved: number;
        holidayHoursPending: number;
        expenseApproved: number;
        expensePending: number;
      }
    >
  >({});
  const [sortConfig, setSortConfig] = useState<{
    key: keyof PayrollRecord;
    dir: 'asc' | 'desc';
  } | null>(null);
  const [saving, setSaving] = useState<boolean>(false);
  const [saveStatus, setSaveStatus] = useState<{ type: 'info' | 'success' | 'error'; text: string } | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState<boolean>(false);

  // Breakdown Preview Modal
  const [previewRecord, setPreviewRecord] = useState<PayrollRecord | null>(null);

  // Batch Email Confirmation Modal
  const [isBatchEmailModalOpen, setIsBatchEmailModalOpen] = useState<boolean>(false);
  const [emailProgress, setEmailProgress] = useState<{ sent: number; total: number; isSending: boolean } | null>(null);

  // Break Minutes -> Decimal Hours Calculator Modal
  const [breakCalcTarget, setBreakCalcTarget] = useState<{
    staffId: string;
    fullName: string;
    allowedMinutes: number;
    currentExtraHours: number;
  } | null>(null);
  const [breakTakenMinutesInput, setBreakTakenMinutesInput] = useState<number>(55);
  const [totalExtraMinutesInput, setTotalExtraMinutesInput] = useState<number>(30);

  useEffect(() => {
    loadPayrollData(periodId);
  }, [periodId]);

  useEffect(() => {
    const unsubscribeLeaves = subscribeToLeaveRequests(() => {
      if (!hasUnsavedChanges) {
        void loadPayrollData(periodId);
      }
    });
    const unsubscribeClaims = subscribeToExpenseClaims(() => {
      if (!hasUnsavedChanges) {
        void loadPayrollData(periodId);
      }
    });
    return () => {
      unsubscribeLeaves();
      unsubscribeClaims();
    };
  }, [periodId, hasUnsavedChanges]);

  async function loadPayrollData(pId: string) {
    setLoading(true);
    setSaveStatus(null);
    try {
      // 1. Load Company Settings
      const company = await getCompanySettings();
      if (company) setCompanySettings(company);

      // 2. Load Terms Version
      const termsVersion = (await getLatestPublishedTerms()) || (await getTerm('terms-v1.0'));
      if (termsVersion) setTerms(termsVersion);

      // 2b. Load the active rule set so settings edits drive the calculations.
      const loadedRules = (await getPayrollRules(DEFAULT_PAYROLL_RULES.id)) ?? DEFAULT_PAYROLL_RULES;
      setRules(loadedRules);

      // 3. Load Staff (active + any exited/inactive staff who left during/after this period or already have a record)
      const [allStaff, existingRecords, allLeaveRequests, allExpenseClaims, allPeriods] = await Promise.all([
        listStaff(),
        listPayrollRecords(pId),
        listLeaveRequests().catch(() => [] as LeaveRequest[]),
        listExpenseClaims().catch(() => [] as ExpenseClaim[]),
        listPayrollPeriods().catch(() => [] as PayrollPeriod[]),
      ]);
      setKnownPeriodIds(allPeriods.map((p) => p.id));
      const activeStaffOnly = allStaff.filter((s) => s.status === 'Active');
      const inactiveStaffOnly = allStaff.filter((s) => s.status !== 'Active');
      const inactiveIds = new Set(inactiveStaffOnly.map((s) => s.id));
      setStaffList(activeStaffOnly);
      setOldStaffList(inactiveStaffOnly);
      setOldStaffRecords(existingRecords.filter((r) => inactiveIds.has(r.staffId)));
      const payrollEligibleStaff = activeStaffOnly;

      // 4. Load Period definition or create if missing
      const existingPeriod = allPeriods.find((p) => p.id === pId) || (await getPayrollPeriod(pId));
      const days = getDaysInPeriod(pId);

      let currentPeriod: PayrollPeriod;
      if (existingPeriod) {
        currentPeriod = existingPeriod;
      } else {
        const [yearStr, monthStr] = pId.split('-');
        const monthNames = [
          'January', 'February', 'March', 'April', 'May', 'June',
          'July', 'August', 'September', 'October', 'November', 'December'
        ];
        const monthName = monthNames[parseInt(monthStr, 10) - 1] || 'Current';

        currentPeriod = {
          id: pId,
          month: monthName,
          year: parseInt(yearStr, 10),
          daysInMonth: days,
          status: 'Draft',
          ruleVersionId: loadedRules.id,
          termsVersionId: 'terms-v1.0',
          totalEmployees: payrollEligibleStaff.length,
          totalBaseSalary: 0,
          totalAdditions: 0,
          totalDeductions: 0,
          totalNetPayout: 0,
          createdBy: userProfile?.email || 'admin@topclues.in',
          createdAt: new Date().toISOString(),
        };
        await savePayrollPeriod(currentPeriod);
      }
      setPeriod(currentPeriod);

      // 5. Summarize CEO-approved leaves and submitted claims for this period

      const nextClaimSummary: Record<
        string,
        {
          extraApproved: number;
          extraPending: number;
          outdoorDayApproved: number;
          outdoorDayPending: number;
          outdoorNightApproved: number;
          outdoorNightPending: number;
          holidayDayApproved: number;
          holidayDayPending: number;
          holidayHoursApproved: number;
          holidayHoursPending: number;
          expenseApproved: number;
          expensePending: number;
        }
      > = {};
      for (const claim of allExpenseClaims) {
        if (!claim.expenseDate || claim.expenseDate.slice(0, 7) !== pId) continue;
        if (claim.status === 'REJECTED') continue;
        const entry =
          nextClaimSummary[claim.staffId] ??
          (nextClaimSummary[claim.staffId] = {
            extraApproved: 0,
            extraPending: 0,
            outdoorDayApproved: 0,
            outdoorDayPending: 0,
            outdoorNightApproved: 0,
            outdoorNightPending: 0,
            holidayDayApproved: 0,
            holidayDayPending: 0,
            holidayHoursApproved: 0,
            holidayHoursPending: 0,
            expenseApproved: 0,
            expensePending: 0,
          });
        const amt = Number(claim.amount) || 0;
        if (claim.claimType === 'EXTRA_HOURS') {
          if (claim.status === 'APPROVED') entry.extraApproved = roundToPaise(entry.extraApproved + amt);
          else entry.extraPending = roundToPaise(entry.extraPending + amt);
        } else if (claim.claimType === 'OUTDOOR_DAY') {
          if (claim.status === 'APPROVED') entry.outdoorDayApproved = roundToPaise(entry.outdoorDayApproved + amt);
          else entry.outdoorDayPending = roundToPaise(entry.outdoorDayPending + amt);
        } else if (claim.claimType === 'OUTDOOR_NIGHT_STAY') {
          if (claim.status === 'APPROVED') entry.outdoorNightApproved = roundToPaise(entry.outdoorNightApproved + amt);
          else entry.outdoorNightPending = roundToPaise(entry.outdoorNightPending + amt);
        } else if (claim.claimType === 'HOLIDAY_DAY') {
          if (claim.status === 'APPROVED') entry.holidayDayApproved = roundToPaise(entry.holidayDayApproved + amt);
          else entry.holidayDayPending = roundToPaise(entry.holidayDayPending + amt);
        } else if (claim.claimType === 'HOLIDAY_HOURS') {
          if (claim.status === 'APPROVED') entry.holidayHoursApproved = roundToPaise(entry.holidayHoursApproved + amt);
          else entry.holidayHoursPending = roundToPaise(entry.holidayHoursPending + amt);
        } else {
          if (claim.status === 'APPROVED') entry.expenseApproved = roundToPaise(entry.expenseApproved + amt);
          else entry.expensePending = roundToPaise(entry.expensePending + amt);
        }
      }
      setClaimSummaryByStaff(nextClaimSummary);
      const recordMap: Record<string, PayrollRecord> = {};
      existingRecords.forEach((record) => {
        recordMap[record.staffId] = record;
      });

      const approvedLeavesByStaff = new Map<string, { clDays: number; elCount: number; lwpDays: number }>();
      for (const req of allLeaveRequests) {
        if (req.status !== 'APPROVED' || req.leaveMonth !== pId) continue;
        const current = approvedLeavesByStaff.get(req.staffId) ?? { clDays: 0, elCount: 0, lwpDays: 0 };
        if (req.leaveType === 'CL') current.clDays += req.days;
        else if (req.leaveType === 'EL') current.elCount += req.days;
        else if (req.leaveType === 'LWP') current.lwpDays += req.days;
        approvedLeavesByStaff.set(req.staffId, current);
      }

      // Synchronize with payroll-eligible staff (active + exited during/after period or existing record).
      // Draft/calculated periods are recomputed with the current rules so settings changes and CEO-approved leaves take effect immediately.
      const shouldRecalculate = currentPeriod.status === 'Draft' || currentPeriod.status === 'Calculated';
      let syncedLeavesStaffCount = 0;
      const synchedRecords: PayrollRecord[] = payrollEligibleStaff.map((staff) => {
        const existing = recordMap[staff.id];
        const approved = approvedLeavesByStaff.get(staff.id);
        if (existing) {
          if (!shouldRecalculate) return existing;

          const lwpDays = Math.max(existing.lwpDays, approved?.lwpDays ?? 0);
          const clDays = Math.max(existing.clDays, approved?.clDays ?? 0);
          const elCount = Math.max(existing.elCount, approved?.elCount ?? 0);

          if (lwpDays > existing.lwpDays || clDays > existing.clDays || elCount > existing.elCount) {
            syncedLeavesStaffCount += 1;
          }

          const recalculated = calculatePayroll(
            {
              monthlySalary: staff.monthlySalary,
              lwpDays,
              clDays,
              elCount,
              lateCount: existing.lateCount,
              extraBreakHours: existing.extraBreakHours,
              earlyLeaveHours: existing.earlyLeaveHours,
              extraPayment: existing.extraPayment,
              extraHours: existing.extraHours,
              extraHoursClaim: existing.extraHoursClaim ?? 0,
              holidayWorkingDays: existing.holidayWorkingDays,
              outdoorWorkingDays: existing.outdoorWorkingDays,
              outstationNightStayDays: existing.outstationNightStayDays ?? 0,
              outdoorClaim: existing.outdoorClaim ?? 0,
              holidayWorkingHours: existing.holidayWorkingHours,
              expenseClaimsTotal: Math.max(
                existing.expenseClaimsTotal ?? 0,
                nextClaimSummary[staff.id]?.expenseApproved ?? 0
              ),
            },
            days,
            loadedRules
          );

          return {
            ...existing,
            employeeCode: staff.employeeCode,
            fullName: staff.fullName,
            department: staff.department,
            designation: staff.designation,
            dateOfJoining: staff.dateOfJoining,
            bankName: staff.bankName,
            accountNumberMasked: staff.accountNumberMasked,
            ifsc: staff.ifsc,
            monthlySalary: staff.monthlySalary,
            lwpDays,
            clDays,
            elCount,
            ...recalculated,
            ruleVersionId: loadedRules.id,
          };
        }

        // Initialize new record with CEO-approved leaves for the period
        const inputs = {
          monthlySalary: staff.monthlySalary,
          lwpDays: approved?.lwpDays ?? 0,
          clDays: approved?.clDays ?? 0,
          elCount: approved?.elCount ?? 0,
          lateCount: 0,
          extraBreakHours: 0,
          earlyLeaveHours: 0,
          extraPayment: 0,
          extraHours: 0,
          extraHoursClaim: 0,
          holidayWorkingDays: 0,
          outdoorWorkingDays: 0,
          outstationNightStayDays: 0,
          outdoorClaim: 0,
          holidayWorkingHours: 0,
          expenseClaimsTotal: nextClaimSummary[staff.id]?.expenseApproved ?? 0,
          remarks: '',
        };

        const calc = calculatePayroll(inputs, days, loadedRules);

        return {
          id: staff.id,
          periodId: pId,
          staffId: staff.id,
          employeeCode: staff.employeeCode,
          fullName: staff.fullName,
          department: staff.department,
          designation: staff.designation,
          dateOfJoining: staff.dateOfJoining,
          bankName: staff.bankName,
          accountNumberMasked: staff.accountNumberMasked,
          ifsc: staff.ifsc,
          ...inputs,
          ...calc,
          slipVersion: 1,
          slipStatus: 'NotGenerated',
          emailStatus: 'NotSent',
          termsVersionId: 'terms-v1.0',
          ruleVersionId: loadedRules.id,
          updatedAt: new Date().toISOString(),
        };
      });

      setRecords(synchedRecords);
      setHasUnsavedChanges(syncedLeavesStaffCount > 0);
      if (syncedLeavesStaffCount > 0) {
        setSaveStatus({
          type: 'info',
          text: `Synced CEO-approved leaves for ${syncedLeavesStaffCount} staff member(s) into this ${currentPeriod.status} payroll. Click "Save Draft" to persist.`,
        });
      }
    } catch (err) {
      console.error('Error loading payroll data:', err);
    } finally {
      setLoading(false);
    }
  }

  // Update input for an employee
  function handleInputChange(staffId: string, field: keyof PayrollRecord, value: any) {
    if (period?.status === 'Finalized' || period?.status === 'Closed') {
      alert('This payroll period is Finalized and locked. Only Super Admin can reopen.');
      return;
    }

    const sanitizedValue =
      typeof value === 'number'
        ? field === 'lateCount'
          ? Math.max(0, Math.round(value))
          : Math.max(0, value)
        : value;

    setHasUnsavedChanges(true);

    setRecords((prev) =>
      prev.map((r) => {
        if (r.staffId !== staffId) return r;

        const updated = {
          ...r,
          [field]: sanitizedValue,
        };

        // Recompute live calculation deterministically
        const calc = calculatePayroll(
          {
            monthlySalary: updated.monthlySalary,
            lwpDays: updated.lwpDays,
            clDays: updated.clDays,
            elCount: updated.elCount,
            lateCount: updated.lateCount,
            extraBreakHours: updated.extraBreakHours,
            earlyLeaveHours: updated.earlyLeaveHours,
            extraPayment: updated.extraPayment,
            extraHours: updated.extraHours,
            extraHoursClaim: updated.extraHoursClaim ?? 0,
            holidayWorkingDays: updated.holidayWorkingDays,
            outdoorWorkingDays: updated.outdoorWorkingDays,
            outstationNightStayDays: updated.outstationNightStayDays ?? 0,
            outdoorClaim: updated.outdoorClaim ?? 0,
            holidayWorkingHours: updated.holidayWorkingHours,
            expenseClaimsTotal: updated.expenseClaimsTotal ?? 0,
          },
          period?.daysInMonth || 31,
          rules
        );

        return {
          ...updated,
          ...calc,
          updatedAt: new Date().toISOString(),
        };
      })
    );
  }

  // Persist current grid records and period totals to Supabase
  async function persistPayrollDraft() {
    if (!period) throw new Error('No payroll period loaded.');

    const now = new Date().toISOString();
    let sumBase = 0;
    let sumAdd = 0;
    let sumDed = 0;
    let sumNet = 0;

    const recordsToSave = records
      .filter((r) => staffList.some((s) => s.id === r.staffId && s.status === 'Active'))
      .map((r) => {
        sumBase += r.monthlySalary || 0;
        sumAdd += r.grossAdditions || 0;
        sumDed += r.totalDeductions || 0;
        sumNet += r.netSalary || 0;
        return {
          ...r,
          ruleVersionId: rules.id,
          updatedAt: now,
        };
      });

    const nextStatus = period.status === 'Draft' ? 'Calculated' : period.status;
    await savePayrollRecords(recordsToSave);

    // Keep previously generated/published salary slip metadata aligned with edits
    for (const r of recordsToSave) {
      if (r.slipStatus === 'Generated' || r.slipStatus === 'Published') {
        const slipNumber = `TCS-${period.id}-${r.employeeCode}-v${r.slipVersion || 1}`;
        await saveSalarySlip({
          slipNumber,
          periodId: period.id,
          staffId: r.staffId,
          employeeCode: r.employeeCode,
          fullName: r.fullName,
          version: r.slipVersion || 1,
          netSalary: r.netSalary,
          termsVersionId: terms?.id || r.termsVersionId || 'terms-v1.0',
          generatedAt: now,
          isSuperseded: false,
        });
      }
    }

    await updatePayrollPeriod(period.id, {
      totalEmployees: recordsToSave.length,
      totalBaseSalary: sumBase,
      totalAdditions: sumAdd,
      totalDeductions: sumDed,
      totalNetPayout: sumNet,
      ruleVersionId: rules.id,
      status: nextStatus,
    });

    setRecords(recordsToSave);
    setPeriod((prev) =>
      prev
        ? {
            ...prev,
            totalEmployees: recordsToSave.length,
            totalBaseSalary: sumBase,
            totalAdditions: sumAdd,
            totalDeductions: sumDed,
            totalNetPayout: sumNet,
            ruleVersionId: rules.id,
            status: nextStatus,
          }
        : null
    );

    return { recordsToSave, sumNet, nextStatus };
  }

  // Save draft inputs to the database
  async function handleSaveDraft() {
    if (!period) return;
    setSaving(true);
    setSaveStatus({ type: 'info', text: 'Saving changes...' });

    try {
      const { recordsToSave, sumNet } = await persistPayrollDraft();

      await calculateStaffPointsForPeriod(period.id, true).catch(() => undefined);

      await logAuditEvent({
        actorUid: userProfile?.uid || 'HR',
        actorEmail: userProfile?.email || 'hr@topclues.in',
        actorRole: role || 'HR',
        action: 'SAVE_PAYROLL_INPUTS',
        entityType: 'PAYROLL',
        entityId: period.id,
        details: {
          periodId: period.id,
          totalEmployees: recordsToSave.length,
          totalNetPayout: sumNet,
        },
      });

      setHasUnsavedChanges(false);
      setSaveStatus({ type: 'success', text: 'Draft saved and updated successfully.' });
      setTimeout(() => setSaveStatus(null), 3000);
    } catch (err) {
      console.error('Save draft error:', err);
      const message = err instanceof Error ? err.message : 'Error saving draft.';
      setSaveStatus({ type: 'error', text: `Error saving draft: ${message}` });
    } finally {
      setSaving(false);
    }
  }

  // Finalize Payroll Period
  async function handleFinalizePayroll() {
    if (!period) return;
    if (period.status === 'Finalized' || period.status === 'Closed') return;

    const confirmed = window.confirm(
      `Are you sure you want to finalize payroll for ${period.month} ${period.year}?\n\nThis will lock attendance inputs and snapshot calculation rules.`
    );
    if (!confirmed) return;

    setSaving(true);
    setSaveStatus({ type: 'info', text: 'Saving & finalizing payroll period...' });
    try {
      const { sumNet } = await persistPayrollDraft();

      await updatePayrollPeriod(period.id, {
        status: 'Finalized',
        finalizedBy: userProfile?.email,
        finalizedAt: new Date().toISOString(),
      });

      await calculateStaffPointsForPeriod(period.id, true).catch(() => undefined);

      await logAuditEvent({
        actorUid: userProfile?.uid || 'HR',
        actorEmail: userProfile?.email || 'hr@topclues.in',
        actorRole: role || 'HR',
        action: 'FINALIZE_PAYROLL',
        entityType: 'PAYROLL',
        entityId: period.id,
        details: {
          periodId: period.id,
          totalNetPayout: sumNet,
        },
      });

      setPeriod((prev) => (prev ? { ...prev, status: 'Finalized' } : null));
      setHasUnsavedChanges(false);
      setSaveStatus({ type: 'success', text: 'Payroll finalized and locked.' });
      setTimeout(() => setSaveStatus(null), 3000);
    } catch (err) {
      console.error('Finalize error:', err);
      const message = err instanceof Error ? err.message : 'Error finalizing payroll.';
      setSaveStatus({ type: 'error', text: `Error finalizing payroll: ${message}` });
    } finally {
      setSaving(false);
    }
  }

  // Reopen Finalized Payroll (Super Admin only)
  async function handleReopenPayroll() {
    if (!isSuperAdmin) {
      alert('Only a Super Admin is authorized to reopen finalized payroll.');
      return;
    }

    const reason = prompt('Please enter the mandatory audit reason for reopening finalized payroll:');
    if (!reason || !reason.trim()) return;

    setSaving(true);
    try {
      const updated = await reopenPayrollPeriod(periodId, reason.trim());
      setPeriod(updated);
      await loadPayrollData(periodId);
      setSaveStatus({
        type: 'success',
        text: 'Payroll reopened for corrections; previous slips marked superseded and version bumped.',
      });
      setTimeout(() => setSaveStatus(null), 4000);
    } catch (err) {
      console.error('Reopen error:', err);
      const message = err instanceof Error ? err.message : 'Error reopening payroll.';
      setSaveStatus({ type: 'error', text: `Error reopening payroll: ${message}` });
    } finally {
      setSaving(false);
    }
  }

  function handleRecalculateAll() {
    if (isLocked || records.length === 0) return;
    const days = period?.daysInMonth || getDaysInPeriod(periodId);
    setRecords((prev) =>
      prev.map((r) => ({
        ...r,
        ...calculatePayroll(r, days, rules),
        updatedAt: new Date().toISOString(),
      }))
    );
    setHasUnsavedChanges(true);
    setSaveStatus({ type: 'info', text: 'Recalculated all rows using active payroll rules. Click Save & Update to persist.' });
    setTimeout(() => setSaveStatus(null), 3500);
  }

  async function handleDownloadPayrollExcel() {
    if (!periodId) return;
    try {
      const activeRows = await getActivePayrollExport(periodId);
      if (activeRows.length === 0) {
        alert('No active employees found for this payroll period.');
        return;
      }
      const header = [
        'Employee Code',
        'Full Name',
        'Department',
        ...(isSuperAdmin ? ['Bank Account Number'] : []),
        'Base Salary',
        'Present Days',
        'LWP',
        'CL',
        'EL',
        'Late',
        'Extra Break Hrs',
        'Early Leave Hrs',
        'Extra Pay',
        'OT Hrs',
        'Extra Hours Claim',
        'Hol Days',
        'Outdoor Days',
        'Night Stay Days',
        'Outdoor Claim',
        'Hol Hrs',
        'Expenses/Incentives',
        '+Additions',
        '-Deductions',
        'Net Payout',
        'Remarks',
      ];
      const dataRows = activeRows.map((r) => {
        const presentDays = Math.max(0, roundToPaise((r.payrollDays || 30) - (r.lwpDays || 0) - (r.clDays || 0) - (r.elCount || 0)));
        return [
          r.employeeCode,
          r.fullName,
          r.department,
          ...(isSuperAdmin ? [r.accountNumberMasked || ''] : []),
          r.monthlySalary,
          presentDays,
          r.lwpDays || 0,
          r.clDays || 0,
          r.elCount || 0,
          r.lateCount || 0,
          r.extraBreakHours || 0,
          r.earlyLeaveHours || 0,
          r.extraPayment || 0,
          r.extraHours || 0,
          r.extraHoursClaim || 0,
          r.holidayWorkingDays || 0,
          r.outdoorWorkingDays || 0,
          r.outstationNightStayDays || 0,
          r.outdoorClaim || 0,
          r.holidayWorkingHours || 0,
          r.expenseClaimsTotal || 0,
          r.grossAdditions || 0,
          r.totalDeductions || 0,
          r.netSalary || 0,
          r.remarks || '',
        ];
      });
      const ws = XLSX.utils.aoa_to_sheet([header, ...dataRows]);
      ws['!cols'] = header.map((col) => ({ wch: Math.max(12, Math.min(28, col.length + 4)) }));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Active Payroll');
      XLSX.writeFile(wb, `Topclues_Payroll_${periodId}_Active.xlsx`);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to export active payroll Excel.');
    }
  }

  function handleDownloadOldStaffSlip(record: PayrollRecord) {
    if (!companySettings) return;
    const monthName = period?.month || 'Period';
    const year = period?.year || Number(periodId.slice(0, 4)) || new Date().getFullYear();
    const slipNumber = `TCS-${periodId}-${record.employeeCode}-v${record.slipVersion || 1}`;
    const doc = generateSalarySlipPDF({
      record,
      monthName,
      year,
      company: companySettings,
      terms: terms || undefined,
      slipNumber,
      version: record.slipVersion || 1,
      rules,
    });
    doc.save(getSalarySlipFileName(record.fullName, monthName, year));
  }

  // Batch Generate Salary Slips
  async function handleBatchGenerateSlips() {
    if (!companySettings || records.length === 0) return;

    setSaving(true);
    setSaveStatus({ type: 'info', text: 'Saving records & generating salary slips...' });

    try {
      const { recordsToSave } = await persistPayrollDraft();
      const now = new Date().toISOString();

      for (const record of recordsToSave) {
        const slipNumber = `TCS-${periodId}-${record.employeeCode}-v${record.slipVersion || 1}`;

        // Save slip metadata
        await saveSalarySlip({
          slipNumber,
          periodId,
          staffId: record.staffId,
          employeeCode: record.employeeCode,
          fullName: record.fullName,
          version: record.slipVersion || 1,
          netSalary: record.netSalary,
          termsVersionId: terms?.id || 'terms-v1.0',
          generatedAt: now,
          isSuperseded: false,
        });

        // Update record status
        await updatePayrollRecord(periodId, record.staffId, {
          slipStatus: 'Generated',
          updatedAt: now,
        });
      }

      await logAuditEvent({
        actorUid: userProfile?.uid || 'HR',
        actorEmail: userProfile?.email || 'hr@topclues.in',
        actorRole: role || 'HR',
        action: 'BATCH_GENERATE_SLIPS',
        entityType: 'SALARY_SLIP',
        entityId: periodId,
        details: {
          periodId,
          count: recordsToSave.length,
        },
      });

      setRecords((prev) => prev.map((r) => ({ ...r, slipStatus: 'Generated', updatedAt: now })));
      setSaveStatus({ type: 'success', text: 'All salary slips generated successfully.' });
      setTimeout(() => setSaveStatus(null), 3000);
    } catch (err) {
      console.error('Batch generate error:', err);
      const message = err instanceof Error ? err.message : 'Error generating slips.';
      setSaveStatus({ type: 'error', text: `Error generating slips: ${message}` });
    } finally {
      setSaving(false);
    }
  }

  // Batch Email Salary Slips
  async function handleBatchEmailExecution() {
    if (!companySettings || records.length === 0) return;

    setIsBatchEmailModalOpen(false);
    setSaving(true);
    setEmailProgress({ sent: 0, total: records.length, isSending: true });

    try {
      const { recordsToSave } = await persistPayrollDraft();

      let sentCount = 0;
      for (const record of recordsToSave) {
        await queueOrSendSalarySlipEmail({
          record,
          monthName: period?.month || 'July',
          year: period?.year || 2026,
          company: companySettings,
          senderUid: userProfile?.uid || 'HR',
          senderEmail: userProfile?.email || 'hr@topclues.in',
          senderRole: (role as 'SUPER_ADMIN' | 'HR') || 'HR',
        });
        sentCount++;
        setEmailProgress({ sent: sentCount, total: recordsToSave.length, isSending: true });
      }

      setRecords((prev) => prev.map((r) => ({ ...r, emailStatus: 'Sent', slipStatus: 'Published' })));

      // Mark period Published
      await updatePayrollPeriod(periodId, {
        status: 'Published',
        publishedBy: userProfile?.email,
        publishedAt: new Date().toISOString(),
      });
      setPeriod((prev) => (prev ? { ...prev, status: 'Published' } : null));

      setSaveStatus({
        type: 'success',
        text: `Published & dispatched ${sentCount} individual salary slip(s).`,
      });
      setTimeout(() => setSaveStatus(null), 4000);
    } catch (err) {
      console.error('Batch email error:', err);
      const message = err instanceof Error ? err.message : 'Error publishing salary slips.';
      setSaveStatus({ type: 'error', text: `Error publishing salary slips: ${message}` });
    } finally {
      setEmailProgress(null);
      setSaving(false);
    }
  }

  const isLocked = period?.status === 'Finalized' || period?.status === 'Closed';

  function toggleSort(key: keyof PayrollRecord) {
    setSortConfig((prev) => {
      if (!prev || prev.key !== key) return { key, dir: 'desc' };
      if (prev.dir === 'desc') return { key, dir: 'asc' };
      return null;
    });
  }

  const displayedRecords = useMemo(() => {
    if (!sortConfig) return records;
    const { key, dir } = sortConfig;
    const factor = dir === 'asc' ? 1 : -1;
    return [...records].sort((a, b) => {
      const av = a[key];
      const bv = b[key];
      if (typeof av === 'number' && typeof bv === 'number') {
        return (av - bv) * factor;
      }
      return String(av ?? '').localeCompare(String(bv ?? '')) * factor;
    });
  }, [records, sortConfig]);

  function renderSortHeader(
    label: string,
    sortKey: keyof PayrollRecord,
    align: 'left' | 'center' | 'right' = 'center'
  ) {
    const isActive = sortConfig?.key === sortKey;
    const justify =
      align === 'right'
        ? 'justify-end'
        : align === 'left'
        ? 'justify-start'
        : 'justify-center';
    return (
      <th className="py-2 px-2.5 border-r border-white/15 select-none">
        <button
          type="button"
          onClick={() => toggleSort(sortKey)}
          className={`w-full flex items-center ${justify} gap-1.5 text-[10px] font-semibold leading-tight text-white/95 hover:text-white transition-colors cursor-pointer`}
          title={`Sort by ${label}`}
        >
          <span className="whitespace-normal text-center">{label}</span>
          {isActive && sortConfig.dir === 'asc' ? (
            <ChevronUp className="w-3 h-3 shrink-0 text-amber-300" />
          ) : (
            <ChevronDown
              className={`w-3 h-3 shrink-0 ${isActive ? 'text-amber-300' : 'text-white/70'}`}
            />
          )}
        </button>
      </th>
    );
  }

  const periodOptions = useMemo(
    () => buildPayrollPeriodOptions([...knownPeriodIds, periodId], { order: 'asc' }),
    [knownPeriodIds, periodId]
  );

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-slate-200 dark:border-slate-800">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Monthly Payroll & Attendance Entry
            </h1>
            <span
              className={`px-2 py-0.5 rounded text-[11px] font-mono font-medium ${
                isLocked
                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200'
                  : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200'
              }`}
            >
              {period?.status || 'Draft'}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Enter monthly attendance, casual leaves, overtime, and field days. Intermediate components calculate live.
          </p>
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Month Selector */}
          <select
            value={periodId}
            onChange={(e) => setPeriodId(e.target.value)}
            className="text-xs px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-medium"
          >
            {periodOptions.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>

          {!isLocked ? (
            <>
              <button
                onClick={handleRecalculateAll}
                disabled={saving}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 disabled:opacity-50"
              >
                <Calculator className="w-3.5 h-3.5" />
                <span>Recalculate Salary</span>
              </button>

              <button
                onClick={handleSaveDraft}
                disabled={saving}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save Draft</span>
              </button>

              <button
                onClick={handleFinalizePayroll}
                disabled={saving}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Finalize Period</span>
              </button>
            </>
          ) : (
            isSuperAdmin && (
              <button
                onClick={handleReopenPayroll}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100"
              >
                <Unlock className="w-3.5 h-3.5" />
                <span>Reopen Finalized Payroll</span>
              </button>
            )
          )}

          <button
            onClick={handleDownloadPayrollExcel}
            disabled={records.length === 0}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Payroll Report (Excel)</span>
          </button>

          <button
            onClick={handleBatchGenerateSlips}
            disabled={saving}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-900 rounded-lg hover:bg-indigo-100"
          >
            <FileCheck className="w-3.5 h-3.5" />
            <span>Generate Slips</span>
          </button>

          <button
            onClick={() => setIsBatchEmailModalOpen(true)}
            disabled={saving}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-sm"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Publish & Email</span>
          </button>
        </div>
      </div>

      {saveStatus && (
        <div
          className={`p-3 text-xs rounded-lg border flex items-center justify-between ${
            saveStatus.type === 'error'
              ? 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-900'
              : saveStatus.type === 'success'
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900'
              : 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-900'
          }`}
        >
          <span>{saveStatus.text}</span>
        </div>
      )}

      {emailProgress && (
        <div className="p-4 rounded-xl bg-indigo-50 dark:bg-indigo-950 border border-indigo-200 dark:border-indigo-800 text-xs text-indigo-900 dark:text-indigo-200">
          <div className="font-semibold flex items-center justify-between mb-2">
            <span>Dispatching individual salary slip emails...</span>
            <span className="tabular-nums">
              {emailProgress.sent} / {emailProgress.total}
            </span>
          </div>
          <div className="w-full h-2 rounded-full bg-indigo-200 dark:bg-indigo-900 overflow-hidden">
            <div
              className="h-full bg-indigo-600 transition-all duration-200"
              style={{ width: `${(emailProgress.sent / emailProgress.total) * 100}%` }}
            />
          </div>
        </div>
      )}

      {/* Current Active Payroll vs Old Staff Tab Switcher (matches Staff Directory) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setPayrollTab('current')}
            className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
              payrollTab === 'current'
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50'
            }`}
          >
            Active Payroll ({records.length})
          </button>
          <button
            type="button"
            onClick={() => setPayrollTab('old')}
            className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
              payrollTab === 'old'
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50'
            }`}
          >
            Old Staff ({oldStaffList.length})
          </button>
        </div>
        <div className="text-xs text-slate-500 dark:text-slate-400">
          {payrollTab === 'current' ? (
            <>
              Active Base Total:{' '}
              <span className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                {formatIndianCurrency(records.reduce((s, r) => s + (r.monthlySalary || 0), 0))}
              </span>
            </>
          ) : (
            <span>Read-only historical payroll &amp; slips (excluded from current monthly totals)</span>
          )}
        </div>
      </div>

      {payrollTab === 'old' ? (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-3 px-4 font-semibold">Employee</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold">Leaving Date</th>
                  <th className="py-3 px-4 font-semibold text-right">Last Base</th>
                  <th className="py-3 px-4 font-semibold text-right">{period?.month || periodId} Net</th>
                  <th className="py-3 px-4 font-semibold">Slip Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Historical Slip</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {oldStaffList.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-400">
                      No old / inactive staff records found.
                    </td>
                  </tr>
                ) : (
                  oldStaffList.map((member) => {
                    const rec = oldStaffRecords.find((r) => r.staffId === member.id);
                    return (
                      <tr key={member.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">{member.fullName}</div>
                          <div className="text-[11px] font-mono text-slate-400">
                            {member.employeeCode} · {member.department}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              member.status === 'Left'
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                                : 'bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                            }`}
                          >
                            {member.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-slate-600 dark:text-slate-300 font-mono text-[11px]">
                          {member.leavingDate ? member.leavingDate.slice(0, 10) : '-'}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums text-slate-700 dark:text-slate-300">
                          {formatIndianCurrency(rec ? rec.monthlySalary : member.monthlySalary || 0)}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                          {rec ? formatIndianCurrency(rec.netSalary) : <span className="text-slate-400 font-normal">No record</span>}
                        </td>
                        <td className="py-3 px-4 text-[11px] text-slate-600 dark:text-slate-300">
                          {rec ? `${rec.slipStatus} (v${rec.slipVersion || 1})` : '—'}
                        </td>
                        <td className="py-3 px-4 text-right">
                          {rec ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setPreviewRecord(rec)}
                                className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                                title="View Historical Breakdown"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDownloadOldStaffSlip(rec)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
                              >
                                <Download className="w-3 h-3" />
                                PDF
                              </button>
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400">No slip</span>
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
      ) : (
      /* Main High-Density Calculation Grid */
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
        <div className="overflow-auto max-h-[72vh]">
          <table className="w-full text-left text-xs whitespace-nowrap border-separate border-spacing-0">
            <thead className="text-[11px] font-semibold sticky top-0 z-20">
              {/* Group Header Row */}
              <tr>
                <th
                  rowSpan={2}
                  className="py-2.5 px-3 font-semibold sticky left-0 bg-slate-800 text-white z-30 border-r border-slate-700"
                >
                  Employee
                </th>
                <th colSpan={1} className="py-1.5 px-3 text-center bg-[#2b4480] text-white border-r border-white/20">
                  Base Salary
                </th>
                <th colSpan={3} className="py-1.5 px-3 text-center bg-[#0d5c63] text-white border-r border-white/20">
                  Leave Tracking
                </th>
                <th colSpan={1} className="py-1.5 px-3 text-center bg-[#fbe4d5] text-orange-950 border-r border-slate-300">
                  Late Arrivals
                </th>
                <th colSpan={2} className="py-1.5 px-3 text-center bg-[#3b526b] text-white border-r border-white/20">
                  Time Deductions
                </th>
                <th colSpan={9} className="py-1.5 px-3 text-center bg-[#4f772d] text-white border-r border-white/20">
                  Additional Earnings
                </th>
                <th colSpan={1} className="py-1.5 px-3 text-center bg-[#0b3954] text-white border-r border-white/20">
                  Payroll Result
                </th>
                <th colSpan={1} className="py-1.5 px-3 text-center bg-[#334155] text-white border-r border-white/20">
                  Notes
                </th>
                <th
                  rowSpan={2}
                  className="py-2.5 px-3 font-semibold text-center bg-slate-800 text-white"
                >
                  Preview
                </th>
              </tr>
              {/* Column Header Row */}
              <tr className="bg-[#4b5c73] text-white text-[10px]">
                {renderSortHeader('Monthly Salary', 'monthlySalary', 'right')}
                {renderSortHeader('LWP Days', 'lwpDays', 'center')}
                {renderSortHeader('CL Days (excl. EL)', 'clDays', 'center')}
                {renderSortHeader('EL Days', 'elCount', 'center')}
                {renderSortHeader('Late Count ≤15 min', 'lateCount', 'center')}
                {renderSortHeader('Extra Break Hours', 'extraBreakHours', 'center')}
                {renderSortHeader('Early Leave Hours', 'earlyLeaveHours', 'center')}
                {renderSortHeader('Extra Payment', 'extraPayment', 'center')}
                {renderSortHeader('Extra Hours', 'extraHours', 'center')}
                {renderSortHeader('Extra Hours Claim (₹)', 'extraHoursClaim', 'center')}
                {renderSortHeader('Holiday Work Days', 'holidayWorkingDays', 'center')}
                {renderSortHeader('Outdoor Work Days', 'outdoorWorkingDays', 'center')}
                {renderSortHeader('Outdoor Night Stay', 'outstationNightStayDays', 'center')}
                {renderSortHeader('Outdoor Claim (₹)', 'outdoorClaim', 'center')}
                {renderSortHeader('Holiday Work Hours', 'holidayWorkingHours', 'center')}
                {renderSortHeader('Expenses / Incentives (₹)', 'expenseClaimsTotal', 'center')}
                {renderSortHeader('Net Salary', 'netSalary', 'right')}
                {renderSortHeader('Remarks', 'remarks', 'center')}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {displayedRecords.length === 0 ? (
                <tr>
                  <td colSpan={20} className="py-8 text-center text-slate-400">
                    No active staff found for this payroll cycle.
                  </td>
                </tr>
              ) : (
                displayedRecords.map((r) => (
                  <tr key={r.staffId} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                    {/* Employee Identity */}
                    <td className="py-2 px-3 sticky left-0 bg-white dark:bg-slate-900 z-10 border-r border-slate-200 dark:border-slate-800 shadow-xs">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">{r.fullName}</span>
                        {(() => {
                          const member = staffList.find((s) => s.id === r.staffId);
                          if (!member || member.status === 'Active') return null;
                          return (
                            <span
                              className={`px-1.5 py-0.5 rounded-full text-[9px] font-semibold ${
                                member.status === 'Left'
                                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                                  : 'bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                              }`}
                            >
                              {member.status}
                            </span>
                          );
                        })()}
                      </div>
                      <div className="text-[10px] text-slate-400 font-mono">
                        {r.employeeCode} · {r.department}
                      </div>
                    </td>

                    {/* Monthly Salary */}
                    <td className="py-2 px-3 text-right font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {formatIndianCurrency(r.monthlySalary)}
                    </td>

                    {/* LWP Days */}
                    <td className="py-2 px-2 text-center">
                      <DecimalInput
                        value={r.lwpDays || 0}
                        disabled={isLocked}
                        onChange={(value) => handleInputChange(r.staffId, 'lwpDays', value)}
                      />
                    </td>

                    {/* CL Days */}
                    <td className="py-2 px-2 text-center">
                      <DecimalInput
                        value={r.clDays || 0}
                        disabled={isLocked}
                        onChange={(value) => handleInputChange(r.staffId, 'clDays', value)}
                      />
                    </td>

                    {/* EL Count */}
                    <td className="py-2 px-2 text-center">
                      <DecimalInput
                        value={r.elCount || 0}
                        disabled={isLocked}
                        onChange={(value) => handleInputChange(r.staffId, 'elCount', value)}
                      />
                    </td>

                    {/* Late Count */}
                    <td className="py-2 px-2 text-center">
                      <DecimalInput
                        value={r.lateCount || 0}
                        allowDecimal={false}
                        disabled={isLocked}
                        onChange={(value) => handleInputChange(r.staffId, 'lateCount', value)}
                      />
                    </td>

                    {/* Extra Break Hours */}
                    <td className="py-2 px-2 text-center">
                      <DecimalInput
                        value={r.extraBreakHours || 0}
                        disabled={isLocked}
                        onChange={(value) => handleInputChange(r.staffId, 'extraBreakHours', value)}
                      />
                      <div className="flex items-center justify-center gap-1 mt-0.5 whitespace-nowrap">
                        <span className="text-[9px] text-slate-400 font-mono">
                          {staffList.find((s) => s.id === r.staffId)?.breakMinutes ?? 45}m · ₹{rules.extraBreakRatePerHour}/hr
                        </span>
                        {!isLocked && (
                          <button
                            type="button"
                            onClick={() => {
                              const allowed =
                                staffList.find((s) => s.id === r.staffId)?.breakMinutes ?? 45;
                              const current = r.extraBreakHours || 0;
                              setBreakCalcTarget({
                                staffId: r.staffId,
                                fullName: r.fullName,
                                allowedMinutes: allowed,
                                currentExtraHours: current,
                              });
                              setBreakTakenMinutesInput(allowed + 10);
                              setTotalExtraMinutesInput(Math.round(current * 60) || 30);
                            }}
                            title="Convert break minutes to decimal hours"
                            className="text-[9px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                          >
                            min→hr
                          </button>
                        )}
                      </div>
                    </td>

                    {/* Early Leave Hours */}
                    <td className="py-2 px-2 text-center">
                      <DecimalInput
                        value={r.earlyLeaveHours || 0}
                        disabled={isLocked}
                        onChange={(value) => handleInputChange(r.staffId, 'earlyLeaveHours', value)}
                      />
                    </td>

                    {/* Extra Pay */}
                    <td className="py-2 px-2 text-center">
                      <DecimalInput
                        value={r.extraPayment || 0}
                        disabled={isLocked}
                        onChange={(value) => handleInputChange(r.staffId, 'extraPayment', value)}
                      />
                    </td>

                    {/* OT Hours */}
                    <td className="py-2 px-2 text-center">
                      <DecimalInput
                        value={r.extraHours || 0}
                        disabled={isLocked}
                        onChange={(value) => handleInputChange(r.staffId, 'extraHours', value)}
                      />
                      {(() => {
                        const cs = claimSummaryByStaff[r.staffId];
                        return (
                          <div className="flex flex-col items-center mt-0.5 text-[9px] leading-tight font-mono whitespace-nowrap">
                            {r.extraHoursPayment > 0 && (
                              <span
                                className="text-emerald-700 dark:text-emerald-400 font-semibold"
                                title={`${r.extraHours} hr × ₹${rules.extraHoursRatePerHour}/hr`}
                              >
                                = ₹{r.extraHoursPayment}
                              </span>
                            )}
                            {cs && cs.extraApproved > 0 && (
                              <span
                                className="text-emerald-600 dark:text-emerald-400"
                                title="CEO-approved EXTRA_HOURS claim auto-synced into Extra Hours"
                              >
                                Claim ✓ ₹{cs.extraApproved}
                              </span>
                            )}
                            {cs && cs.extraPending > 0 && (
                              <span
                                className="text-amber-600 dark:text-amber-400"
                                title="Pending / HR-approved EXTRA_HOURS claim (not synced yet)"
                              >
                                Pend: ₹{cs.extraPending}
                              </span>
                            )}
                          </div>
                        );
                      })()}
                    </td>

                    {/* Extra Hours Claim (₹) — manual adjustment only */}
                    <td className="py-2 px-2 text-center">
                      <DecimalInput
                        value={r.extraHoursClaim || 0}
                        disabled={isLocked}
                        onChange={(value) => handleInputChange(r.staffId, 'extraHoursClaim', value)}
                      />
                      <div
                        className="text-[9px] text-slate-400 font-mono mt-0.5 whitespace-nowrap"
                        title="Approved Extra Hours claims auto-sync to the Extra Hours column on the left. Use this field only for manual extra ₹."
                      >
                        manual extra ₹
                      </div>
                    </td>

                    {/* Holiday Working Days */}
                    <td className="py-2 px-2 text-center">
                      <DecimalInput
                        value={r.holidayWorkingDays || 0}
                        disabled={isLocked}
                        onChange={(value) => handleInputChange(r.staffId, 'holidayWorkingDays', value)}
                      />
                      {(() => {
                        const cs = claimSummaryByStaff[r.staffId];
                        return (
                          <div className="flex flex-col items-center mt-0.5 text-[9px] leading-tight font-mono whitespace-nowrap">
                            {r.holidayDayPayment > 0 && (
                              <span
                                className="text-emerald-700 dark:text-emerald-400 font-semibold"
                                title={`${r.holidayWorkingDays} day × ${rules.holidayWorkingDayMultiplier}× per-day`}
                              >
                                = ₹{r.holidayDayPayment}
                              </span>
                            )}
                            {cs && cs.holidayDayApproved > 0 && (
                              <span
                                className="text-emerald-600 dark:text-emerald-400"
                                title="CEO-approved HOLIDAY_DAY claim auto-synced into Holiday Work Days"
                              >
                                Claim ✓ ₹{cs.holidayDayApproved}
                              </span>
                            )}
                            {cs && cs.holidayDayPending > 0 && (
                              <span
                                className="text-amber-600 dark:text-amber-400"
                                title="Pending / HR-approved HOLIDAY_DAY claim (not synced yet)"
                              >
                                Pend: ₹{cs.holidayDayPending}
                              </span>
                            )}
                          </div>
                        );
                      })()}
                    </td>

                    {/* Outdoor Days */}
                    <td className="py-2 px-2 text-center">
                      <DecimalInput
                        value={r.outdoorWorkingDays || 0}
                        disabled={isLocked}
                        onChange={(value) => handleInputChange(r.staffId, 'outdoorWorkingDays', value)}
                      />
                      {(() => {
                        const cs = claimSummaryByStaff[r.staffId];
                        return (
                          <div className="flex flex-col items-center mt-0.5 text-[9px] leading-tight font-mono whitespace-nowrap">
                            {r.outdoorPayment > 0 ? (
                              <span
                                className="text-emerald-700 dark:text-emerald-400 font-semibold"
                                title={`${r.outdoorWorkingDays} day × ₹${rules.outdoorWorkRatePerDay}/day`}
                              >
                                = ₹{r.outdoorPayment}
                              </span>
                            ) : (
                              <span className="text-slate-400">₹{rules.outdoorWorkRatePerDay}/day</span>
                            )}
                            {cs && cs.outdoorDayApproved > 0 && (
                              <span
                                className="text-emerald-600 dark:text-emerald-400"
                                title="CEO-approved OUTDOOR_DAY claim auto-synced into Outdoor Work Days"
                              >
                                Claim ✓ ₹{cs.outdoorDayApproved}
                              </span>
                            )}
                            {cs && cs.outdoorDayPending > 0 && (
                              <span
                                className="text-amber-600 dark:text-amber-400"
                                title="Pending / HR-approved OUTDOOR_DAY claim (not synced yet)"
                              >
                                Pend: ₹{cs.outdoorDayPending}
                              </span>
                            )}
                          </div>
                        );
                      })()}
                    </td>

                    {/* Outdoor Night Stay Days */}
                    <td className="py-2 px-2 text-center">
                      <DecimalInput
                        value={r.outstationNightStayDays || 0}
                        disabled={isLocked}
                        onChange={(value) => handleInputChange(r.staffId, 'outstationNightStayDays', value)}
                      />
                      {(() => {
                        const cs = claimSummaryByStaff[r.staffId];
                        return (
                          <div className="flex flex-col items-center mt-0.5 text-[9px] leading-tight font-mono whitespace-nowrap">
                            {(r.outstationNightStayPayment || 0) > 0 ? (
                              <span
                                className="text-emerald-700 dark:text-emerald-400 font-semibold"
                                title={`${r.outstationNightStayDays} night × ₹${rules.outstationNightStayRate ?? 500}/night`}
                              >
                                = ₹{r.outstationNightStayPayment}
                              </span>
                            ) : (
                              <span className="text-slate-400">₹{rules.outstationNightStayRate ?? 500}/night</span>
                            )}
                            {cs && cs.outdoorNightApproved > 0 && (
                              <span
                                className="text-emerald-600 dark:text-emerald-400"
                                title="CEO-approved OUTDOOR_NIGHT_STAY claim auto-synced into Outdoor Night Stay"
                              >
                                Claim ✓ ₹{cs.outdoorNightApproved}
                              </span>
                            )}
                            {cs && cs.outdoorNightPending > 0 && (
                              <span
                                className="text-amber-600 dark:text-amber-400"
                                title="Pending / HR-approved OUTDOOR_NIGHT_STAY claim (not synced yet)"
                              >
                                Pend: ₹{cs.outdoorNightPending}
                              </span>
                            )}
                          </div>
                        );
                      })()}
                    </td>

                    {/* Outdoor Claim (₹) — manual adjustment only */}
                    <td className="py-2 px-2 text-center">
                      <DecimalInput
                        value={r.outdoorClaim || 0}
                        disabled={isLocked}
                        onChange={(value) => handleInputChange(r.staffId, 'outdoorClaim', value)}
                      />
                      <div
                        className="text-[9px] text-slate-400 font-mono mt-0.5 whitespace-nowrap"
                        title="Approved Outdoor Day & Night Stay claims auto-sync into the two columns on the left. Use this field only for manual extra ₹."
                      >
                        manual extra ₹
                      </div>
                    </td>

                    {/* Holiday Working Hours */}
                    <td className="py-2 px-2 text-center">
                      <DecimalInput
                        value={r.holidayWorkingHours || 0}
                        disabled={isLocked}
                        onChange={(value) => handleInputChange(r.staffId, 'holidayWorkingHours', value)}
                      />
                      {(() => {
                        const cs = claimSummaryByStaff[r.staffId];
                        return (
                          <div className="flex flex-col items-center mt-0.5 text-[9px] leading-tight font-mono whitespace-nowrap">
                            {r.holidayHourlyPayment > 0 && (
                              <span
                                className="text-emerald-700 dark:text-emerald-400 font-semibold"
                                title={`${r.holidayWorkingHours} hr × ₹${rules.holidayHourlyRate}/hr`}
                              >
                                = ₹{r.holidayHourlyPayment}
                              </span>
                            )}
                            {cs && cs.holidayHoursApproved > 0 && (
                              <span
                                className="text-emerald-600 dark:text-emerald-400"
                                title="CEO-approved HOLIDAY_HOURS claim auto-synced into Holiday Work Hours"
                              >
                                Claim ✓ ₹{cs.holidayHoursApproved}
                              </span>
                            )}
                            {cs && cs.holidayHoursPending > 0 && (
                              <span
                                className="text-amber-600 dark:text-amber-400"
                                title="Pending / HR-approved HOLIDAY_HOURS claim (not synced yet)"
                              >
                                Pend: ₹{cs.holidayHoursPending}
                              </span>
                            )}
                          </div>
                        );
                      })()}
                    </td>

                    {/* Approved Expenses & Incentives (Petrol, Food, Telecaller, Other) */}
                    <td className="py-2 px-2 text-center">
                      <DecimalInput
                        value={r.expenseClaimsTotal || 0}
                        disabled={isLocked}
                        onChange={(value) => handleInputChange(r.staffId, 'expenseClaimsTotal', value)}
                      />
                      {(() => {
                        const cs = claimSummaryByStaff[r.staffId];
                        if (!cs || (cs.expenseApproved <= 0 && cs.expensePending <= 0)) return null;
                        return (
                          <div className="flex flex-col items-center mt-0.5 text-[9px] leading-tight font-mono whitespace-nowrap">
                            {cs.expenseApproved > 0 && (
                              <span
                                className="text-emerald-600 dark:text-emerald-400"
                                title="CEO-approved Petrol/Food/Incentive/Other claims auto-synced into this field"
                              >
                                Claim ✓ ₹{cs.expenseApproved}
                              </span>
                            )}
                            {cs.expensePending > 0 && (
                              <span
                                className="text-amber-600 dark:text-amber-400"
                                title="Pending / HR-approved Petrol/Food/Incentive/Other claims (not synced yet)"
                              >
                                Pend: ₹{cs.expensePending}
                              </span>
                            )}
                          </div>
                        );
                      })()}
                    </td>

                    {/* Net Salary Payable */}
                    <td className="py-2 px-3 text-right font-bold text-indigo-950 dark:text-indigo-200 bg-indigo-50/50 dark:bg-indigo-950/30 tabular-nums border-r border-slate-200/70 dark:border-slate-800">
                      {formatIndianCurrency(r.netSalary)}
                    </td>

                    {/* Remarks / Notes */}
                    <td className="py-2 px-2 min-w-[160px]">
                      <input
                        type="text"
                        value={r.remarks || ''}
                        disabled={isLocked}
                        onChange={(e) => handleInputChange(r.staffId, 'remarks', e.target.value)}
                        placeholder="Add remarks..."
                        className="w-full px-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 disabled:opacity-60 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                      />
                    </td>

                    {/* Preview Breakdown Action */}
                    <td className="py-2 px-2 text-center">
                      <button
                        onClick={() => setPreviewRecord(r)}
                        className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 rounded"
                        title="View Detailed Math Breakdown"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Sticky Save & Update Action Bar */}
        <div className="sticky bottom-0 z-20 flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur">
          <div className="flex items-center gap-2 text-xs">
            {isLocked ? (
              <span className="inline-flex items-center gap-1.5 font-medium text-amber-700 dark:text-amber-300">
                <Lock className="w-3.5 h-3.5" />
                Period is {period?.status} and locked.
              </span>
            ) : hasUnsavedChanges ? (
              <span className="inline-flex items-center gap-1.5 font-medium text-amber-700 dark:text-amber-300">
                <AlertCircle className="w-3.5 h-3.5" />
                Unsaved changes — click Save & Update to persist.
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-300">
                <CheckCircle className="w-3.5 h-3.5" />
                All changes saved.
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isLocked ? (
              <>
                <button
                  type="button"
                  onClick={handleRecalculateAll}
                  disabled={saving || records.length === 0}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 disabled:opacity-50"
                >
                  <Calculator className="w-3.5 h-3.5" />
                  <span>Recalculate</span>
                </button>
                <button
                  type="button"
                  onClick={handleSaveDraft}
                  disabled={saving || !hasUnsavedChanges}
                  className="flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-sm disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{saving ? 'Saving...' : 'Save & Update'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleFinalizePayroll}
                  disabled={saving}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>Finalize</span>
                </button>
              </>
            ) : (
              isSuperAdmin && (
                <button
                  type="button"
                  onClick={handleReopenPayroll}
                  disabled={saving}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100 disabled:opacity-50"
                >
                  <Unlock className="w-3.5 h-3.5" />
                  <span>Reopen Payroll</span>
                </button>
              )
            )}
          </div>
        </div>
      </div>
      )}

      {/* DETAILED FORMULA BREAKDOWN MODAL */}
      {previewRecord && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 w-full max-w-xl rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Calculation Breakdown: {previewRecord.fullName}
                </h3>
                <div className="text-xs text-slate-500 font-mono">
                  {previewRecord.employeeCode} · {period?.month} {period?.year} ({period?.daysInMonth} Payroll Days)
                </div>
              </div>
              <button
                onClick={() => setPreviewRecord(null)}
                className="text-slate-400 hover:text-slate-600 text-lg"
              >
                &times;
              </button>
            </div>

            <div className="space-y-4 text-xs">
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex justify-between">
                <span>Per-Day Salary Basis (₹{previewRecord.monthlySalary} ÷ {period?.daysInMonth}):</span>
                <span className="font-bold tabular-nums">
                  {formatIndianCurrency(previewRecord.perDaySalary)}
                </span>
              </div>

              {/* Deductions Breakdown Table */}
              <div>
                <div className="font-semibold text-slate-800 dark:text-slate-200 mb-2">
                  Deductions Breakdown
                </div>
                <div className="border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
                  <div className="p-2.5 flex justify-between">
                    <span>LWP ({previewRecord.lwpDays} days × Per-Day Salary):</span>
                    <span className="font-mono tabular-nums">-{formatIndianCurrency(previewRecord.lwpDeduction)}</span>
                  </div>
                  <div className="p-2.5 flex justify-between">
                    <span>Excess CL ({previewRecord.excessCLDays} days beyond quota):</span>
                    <span className="font-mono tabular-nums">-{formatIndianCurrency(previewRecord.excessCLDeduction)}</span>
                  </div>
                  <div className="p-2.5 flex justify-between">
                    <span>Excess EL ({previewRecord.extraELCount} count × {rules.excessELMultiplier}x Per-Day):</span>
                    <span className="font-mono tabular-nums">-{formatIndianCurrency(previewRecord.extraELDeduction)}</span>
                  </div>
                  <div className="p-2.5 flex justify-between">
                    <span>Late Arrivals ({previewRecord.lateCount} count, {previewRecord.chargeableLateDays} days chg):</span>
                    <span className="font-mono tabular-nums">-{formatIndianCurrency(previewRecord.lateDeduction)}</span>
                  </div>
                  <div className="p-2.5 flex justify-between">
                    <span>Extra Breaks ({previewRecord.extraBreakHours} hrs × ₹{rules.extraBreakRatePerHour}):</span>
                    <span className="font-mono tabular-nums">-{formatIndianCurrency(previewRecord.extraBreakDeduction)}</span>
                  </div>
                  <div className="p-2.5 flex justify-between">
                    <span>Early Leaves ({previewRecord.earlyLeaveHours} hrs × ₹{rules.earlyLeaveRatePerHour}):</span>
                    <span className="font-mono tabular-nums">-{formatIndianCurrency(previewRecord.earlyLeaveDeduction)}</span>
                  </div>
                </div>
              </div>

              {/* Additions Breakdown Table */}
              <div>
                <div className="font-semibold text-slate-800 dark:text-slate-200 mb-2">
                  Additions Breakdown
                </div>
                <div className="border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
                  <div className="p-2.5 flex justify-between">
                    <span>Extra Pay:</span>
                    <span className="font-mono tabular-nums">+{formatIndianCurrency(previewRecord.extraPayment)}</span>
                  </div>
                  <div className="p-2.5 flex justify-between">
                    <span>Overtime ({previewRecord.extraHours} hrs × ₹{rules.extraHoursRatePerHour}):</span>
                    <span className="font-mono tabular-nums">+{formatIndianCurrency(previewRecord.extraHoursPayment)}</span>
                  </div>
                  {(previewRecord.extraHoursClaim || 0) > 0 && (
                    <div className="p-2.5 flex justify-between">
                      <span>Extra Hours Claim:</span>
                      <span className="font-mono tabular-nums">+{formatIndianCurrency(previewRecord.extraHoursClaim || 0)}</span>
                    </div>
                  )}
                  <div className="p-2.5 flex justify-between">
                    <span>Full Holiday ({previewRecord.holidayWorkingDays} days × {rules.holidayWorkingDayMultiplier}x Per-Day):</span>
                    <span className="font-mono tabular-nums">+{formatIndianCurrency(previewRecord.holidayDayPayment)}</span>
                  </div>
                  <div className="p-2.5 flex justify-between">
                    <span>Outdoor Field Duty ({previewRecord.outdoorWorkingDays} days × ₹{rules.outdoorWorkRatePerDay}):</span>
                    <span className="font-mono tabular-nums">+{formatIndianCurrency(previewRecord.outdoorPayment)}</span>
                  </div>
                  {(previewRecord.outstationNightStayPayment || 0) > 0 && (
                    <div className="p-2.5 flex justify-between">
                      <span>Outdoor Night Stay ({previewRecord.outstationNightStayDays || 0} nights × ₹{rules.outstationNightStayRate ?? 500}):</span>
                      <span className="font-mono tabular-nums">+{formatIndianCurrency(previewRecord.outstationNightStayPayment || 0)}</span>
                    </div>
                  )}
                  {(previewRecord.outdoorClaim || 0) > 0 && (
                    <div className="p-2.5 flex justify-between">
                      <span>Outdoor Claim:</span>
                      <span className="font-mono tabular-nums">+{formatIndianCurrency(previewRecord.outdoorClaim || 0)}</span>
                    </div>
                  )}
                  <div className="p-2.5 flex justify-between">
                    <span>Holiday Hourly ({previewRecord.holidayWorkingHours} hrs × ₹{rules.holidayHourlyRate}):</span>
                    <span className="font-mono tabular-nums">+{formatIndianCurrency(previewRecord.holidayHourlyPayment)}</span>
                  </div>
                  {(previewRecord.expenseClaimsTotal || 0) > 0 && (
                    <div className="p-2.5 flex justify-between">
                      <span>Approved Expenses &amp; Incentives (Petrol / Food / Incentive / Other):</span>
                      <span className="font-mono tabular-nums">+{formatIndianCurrency(previewRecord.expenseClaimsTotal || 0)}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Final Summary Highlight */}
              <div className="p-4 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 flex justify-between items-center text-sm font-bold">
                <span className="text-indigo-900 dark:text-indigo-200">Total Net Salary:</span>
                <span className="text-indigo-700 dark:text-indigo-300 text-lg tabular-nums">
                  {formatIndianCurrency(previewRecord.netSalary)}
                </span>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                onClick={() => setPreviewRecord(null)}
                className="px-4 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 rounded-lg"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* BATCH EMAIL CONFIRMATION MODAL */}
      {isBatchEmailModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl p-6 space-y-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Confirm Batch Salary Slip Publication & Email
            </h3>
            <p className="text-xs text-slate-500">
              You are about to publish and send separate individual emails to {records.length} active staff members.
              Each email contains their verified salary slip and unique authenticated portal link.
            </p>

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-500">Period:</span>
                <span className="font-semibold">{period?.month} {period?.year}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Total Net Payout:</span>
                <span className="font-semibold tabular-nums">
                  {formatIndianCurrency(records.reduce((s, r) => s + r.netSalary, 0))}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Email Dispatch:</span>
                <span className="font-semibold text-emerald-600">Individual Recipients (No BCC/CC)</span>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setIsBatchEmailModalOpen(false)}
                className="px-3.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Cancel
              </button>
              <button
                onClick={handleBatchEmailExecution}
                className="px-3.5 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg"
              >
                Confirm Batch Dispatch
              </button>
            </div>
          </div>
        </div>
      )}

      {/* BREAK MINUTES TO DECIMAL HOURS CALCULATOR MODAL */}
      {breakCalcTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl p-6 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-indigo-600" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Break Time Calculator (min → hr)
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {breakCalcTarget.fullName} · Allowed: {breakCalcTarget.allowedMinutes} min/day · ₹
                    {rules.extraBreakRatePerHour}/hr extra
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setBreakCalcTarget(null)}
                className="text-slate-400 hover:text-slate-600 text-base leading-none"
              >
                &times;
              </button>
            </div>

            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <span className="text-slate-500">Current Extra Break Hrs:</span>
              <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                {breakCalcTarget.currentExtraHours} hrs (
                {formatIndianCurrency(
                  roundToPaise(breakCalcTarget.currentExtraHours * rules.extraBreakRatePerHour)
                )}
                )
              </span>
            </div>

            {/* Option 1: Daily Break Taken (min) */}
            <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="font-semibold text-slate-800 dark:text-slate-200">
                1. Add a Day&apos;s Break Taken (vs {breakCalcTarget.allowedMinutes} min allowed)
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={breakTakenMinutesInput}
                  onChange={(e) => setBreakTakenMinutesInput(Math.max(0, Number(e.target.value)))}
                  className="w-24 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
                />
                <span className="text-slate-500">min taken</span>
              </div>
              {(() => {
                const extraMin = computeDailyExtraBreakMinutes(
                  breakTakenMinutesInput,
                  breakCalcTarget.allowedMinutes
                );
                const addHours = minutesToDecimalHours(extraMin);
                const nextTotal = roundToPaise(breakCalcTarget.currentExtraHours + addHours);
                return (
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[11px] text-slate-500 font-mono">
                      Extra: {extraMin} min = {addHours} hrs (New total: {nextTotal} hrs)
                    </span>
                    <button
                      type="button"
                      disabled={extraMin <= 0}
                      onClick={() => {
                        handleInputChange(breakCalcTarget.staffId, 'extraBreakHours', nextTotal);
                        setBreakCalcTarget((prev) =>
                          prev ? { ...prev, currentExtraHours: nextTotal } : null
                        );
                      }}
                      className="px-2.5 py-1 text-[11px] font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded disabled:opacity-40"
                    >
                      + Add {addHours} hr
                    </button>
                  </div>
                );
              })()}
            </div>

            {/* Option 2: Set Total Extra Break Minutes */}
            <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="font-semibold text-slate-800 dark:text-slate-200">
                2. Or Set Total Extra Break Minutes (e.g. 30 → 0.50, 40 → 0.67)
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={totalExtraMinutesInput}
                  onChange={(e) => setTotalExtraMinutesInput(Math.max(0, Number(e.target.value)))}
                  className="w-24 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
                />
                <span className="text-slate-500">total extra min</span>
              </div>
              {(() => {
                const decimalHrs = minutesToDecimalHours(totalExtraMinutesInput);
                const deduction = roundToPaise(decimalHrs * rules.extraBreakRatePerHour);
                return (
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[11px] text-slate-500 font-mono">
                      = {decimalHrs} hrs ({formatIndianCurrency(deduction)})
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        handleInputChange(breakCalcTarget.staffId, 'extraBreakHours', decimalHrs);
                        setBreakCalcTarget(null);
                      }}
                      className="px-2.5 py-1 text-[11px] font-semibold text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 rounded hover:bg-slate-800"
                    >
                      Set {decimalHrs} hr
                    </button>
                  </div>
                );
              })()}
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setBreakCalcTarget(null)}
                className="px-3.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
