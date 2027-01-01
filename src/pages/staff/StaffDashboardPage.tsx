/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  Banknote,
  Calendar,
  CheckCircle,
  Download,
  Eye,
  EyeOff,
  FileCheck,
  FileText,
  Mail,
  RefreshCw,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  UserCheck
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LiveSalaryCard } from '../../components/staff/LiveSalaryCard';
import { PwaInstallGuideCard } from '../../components/pwa/PwaInstallGuideCard';
import { CompanySettings, ExpenseClaim, LeaveRequest, PayrollPeriod, PayrollRecord, PayrollRuleConfig, SalaryHistoryEntry, TermsVersion } from '../../types';
import {
  getCompanySettings,
  getMyLiveSalaryData,
  getPayrollRecord,
  getPayrollRules,
  getTerm,
  listPayrollPeriods,
} from '../../lib/api';
import { computeLiveSalaryEstimate } from '../../lib/liveSalaryCalculator';
import { DEFAULT_COMPANY_TIMEZONE, getLocalDateAndTime } from '../../lib/leaveRules';
import { subscribeToExpenseClaims, subscribeToLeaveRequests } from '../../lib/notificationService';
import { generateSalarySlipPDF, getSalarySlipFileName } from '../../lib/pdfGenerator';
import {
  calculatePayroll,
  DEFAULT_PAYROLL_RULES,
  formatIndianCurrency,
  formatKolkataDate,
  formatKolkataDateTime,
  getCurrentIstPeriodId,
  getDaysInPeriod,
} from '../../lib/payrollCalculator';
import { useAuth } from '../../lib/authContext';

interface StaffDashboardPageProps {
  onOpenLiveSalary?: () => void;
}

export const StaffDashboardPage: React.FC<StaffDashboardPageProps> = ({ onOpenLiveSalary }) => {
  const { staffProfile, userProfile, refreshStaffProfile } = useAuth();
  const [periods, setPeriods] = useState<PayrollPeriod[]>([]);
  const [selectedPeriodId, setSelectedPeriodId] = useState<string>('');
  const [latestRecord, setLatestRecord] = useState<PayrollRecord | null>(null);
  const [company, setCompanySettings] = useState<CompanySettings | null>(null);
  const [terms, setTerms] = useState<TermsVersion | null>(null);
  const [rules, setRules] = useState<PayrollRuleConfig>(DEFAULT_PAYROLL_RULES);
  const [loading, setLoading] = useState<boolean>(true);
  const [showSalary, setShowSalary] = useState<boolean>(false);
  const [includePendingLeaves, setIncludePendingLeaves] = useState<boolean>(true);
  const [liveLeaves, setLiveLeaves] = useState<LeaveRequest[]>([]);
  const [liveExpenses, setLiveExpenses] = useState<ExpenseClaim[]>([]);
  const [liveSalaryHistory, setLiveSalaryHistory] = useState<SalaryHistoryEntry[]>([]);
  const [liveCurrentRecord, setLiveCurrentRecord] = useState<PayrollRecord | null>(null);
  const isFetchingRef = useRef<boolean>(false);

  const loadStaffPortalData = useCallback(async () => {
    if (isFetchingRef.current) return;
    isFetchingRef.current = true;
    setLoading(true);
    try {
      const [loadedCompany, termsVersion, loadedRules, loadedPeriods, freshStaff] = await Promise.all([
        getCompanySettings(),
        getTerm('terms-v1.0'),
        getPayrollRules(DEFAULT_PAYROLL_RULES.id),
        listPayrollPeriods(),
        staffProfile?.id ? refreshStaffProfile() : Promise.resolve(null),
      ]);

      const activeStaff = freshStaff ?? staffProfile;
      const currentMonthKey = getLocalDateAndTime(new Date(), DEFAULT_COMPANY_TIMEZONE).date.slice(0, 7);
      if (activeStaff?.id) {
        getMyLiveSalaryData(activeStaff.id, currentMonthKey)
          .then((live) => {
            setLiveLeaves(live.leaveRequests);
            setLiveExpenses(live.expenseClaims);
            setLiveSalaryHistory(live.salaryHistory);
            setLiveCurrentRecord(live.record);
          })
          .catch(() => undefined);
      }

      if (loadedCompany) setCompanySettings(loadedCompany);
      if (termsVersion) setTerms(termsVersion);
      const effectiveRules = loadedRules ?? DEFAULT_PAYROLL_RULES;
      setRules(effectiveRules);
      setPeriods(loadedPeriods);

      const targetPeriodId =
        selectedPeriodId && loadedPeriods.some((p) => p.id === selectedPeriodId)
          ? selectedPeriodId
          : loadedPeriods[0]?.id || selectedPeriodId || currentMonthKey;

      if (targetPeriodId !== selectedPeriodId) {
        setSelectedPeriodId(targetPeriodId);
      }

      const targetPeriod = loadedPeriods.find((p) => p.id === targetPeriodId);

      if (activeStaff) {
        // Read the caller's own payroll record (enforced by RLS)
        const record = await getPayrollRecord(targetPeriodId, activeStaff.id);
        if (record) {
          const isMutable =
            !targetPeriod || targetPeriod.status === 'Draft' || targetPeriod.status === 'Calculated';
          if (isMutable) {
            const days = targetPeriod?.daysInMonth || record.payrollDays || getDaysInPeriod(targetPeriodId);
            const calc = calculatePayroll(record, days, effectiveRules);
            setLatestRecord({ ...record, ...calc });
          } else {
            setLatestRecord(record);
          }
        } else {
          setLatestRecord(null);
        }
      }
    } catch (err) {
      console.warn('Error loading staff portal data:', err);
    } finally {
      isFetchingRef.current = false;
      setLoading(false);
    }
  }, [staffProfile?.id, selectedPeriodId]);

  useEffect(() => {
    void loadStaffPortalData();
  }, [loadStaffPortalData]);

  useEffect(() => {
    if (!staffProfile?.id) return;
    const unsubscribeLeaves = subscribeToLeaveRequests(() => {
      void loadStaffPortalData();
    }, staffProfile.id);
    const unsubscribeClaims = subscribeToExpenseClaims(() => {
      void loadStaffPortalData();
    });
    return () => {
      unsubscribeLeaves();
      unsubscribeClaims();
    };
  }, [staffProfile?.id, loadStaffPortalData]);

  useEffect(() => {
    const handleFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void loadStaffPortalData();
      }
    };
    window.addEventListener('focus', handleFocusOrVisible);
    document.addEventListener('visibilitychange', handleFocusOrVisible);
    return () => {
      window.removeEventListener('focus', handleFocusOrVisible);
      document.removeEventListener('visibilitychange', handleFocusOrVisible);
    };
  }, [loadStaffPortalData]);

  const effectivePeriodId = selectedPeriodId || periods[0]?.id || getCurrentIstPeriodId();
  const activePeriod = periods.find((p) => p.id === effectivePeriodId);
  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  const [yrStr, moStr] = effectivePeriodId.split('-');
  const displayMonth = activePeriod?.month || monthNames[parseInt(moStr, 10) - 1] || 'Current';
  const displayYear = activePeriod?.year || parseInt(yrStr, 10) || new Date().getFullYear();
  const displayDays = activePeriod?.daysInMonth || latestRecord?.payrollDays || getDaysInPeriod(effectivePeriodId);

  const canDownloadLatestSlip = Boolean(
    latestRecord &&
      (latestRecord.slipStatus === 'Generated' ||
        latestRecord.slipStatus === 'Published' ||
        activePeriod?.status === 'Finalized' ||
        activePeriod?.status === 'Closed')
  );

  function handleDownloadMySlip() {
    if (!latestRecord || !company || !canDownloadLatestSlip) return;

    const doc = generateSalarySlipPDF({
      record: latestRecord,
      monthName: displayMonth,
      year: displayYear,
      company,
      terms: terms || undefined,
      slipNumber: `TCS-${effectivePeriodId}-${latestRecord.employeeCode}-v${latestRecord.slipVersion || 1}`,
      version: latestRecord.slipVersion || 1,
      rules,
    });

    const fileName = getSalarySlipFileName(latestRecord.fullName, displayMonth, displayYear);
    doc.save(fileName);
  }

  const currentMonthKey = getLocalDateAndTime(new Date(), DEFAULT_COMPANY_TIMEZONE).date.slice(0, 7);
  const liveEstimate = useMemo(() => {
    if (!staffProfile) return null;
    const currentPeriod = periods.find((p) => p.id === currentMonthKey) ?? null;
    return computeLiveSalaryEstimate({
      staffProfile,
      month: currentMonthKey,
      rules,
      salaryHistory: liveSalaryHistory,
      payrollPeriod: currentPeriod,
      payrollRecord:
        latestRecord?.periodId === currentMonthKey
          ? latestRecord
          : liveCurrentRecord?.periodId === currentMonthKey
          ? liveCurrentRecord
          : null,
      leaveRequests: liveLeaves,
      expenseClaims: liveExpenses,
      includePendingLeaves,
    });
  }, [
    staffProfile,
    periods,
    currentMonthKey,
    rules,
    liveSalaryHistory,
    latestRecord,
    liveCurrentRecord,
    liveLeaves,
    liveExpenses,
    includePendingLeaves,
  ]);

  const maskSalary = (amount: number, prefix = '') =>
    showSalary ? `${prefix}${formatIndianCurrency(amount)}` : '₹ ••••••';

  return (
    <div className="space-y-6">
      {/* Welcome Banner */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Welcome, {staffProfile?.fullName || userProfile?.displayName}
            </h1>
            <span className="px-2 py-0.5 rounded text-[11px] font-mono bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
              Active Staff
            </span>
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {staffProfile?.employeeCode} · {staffProfile?.department} · {staffProfile?.designation} · Joined {formatKolkataDate(staffProfile?.dateOfJoining || '')}
            {latestRecord?.updatedAt && (
              <span className="ml-2 text-slate-400">
                · Updated {formatKolkataDateTime(latestRecord.updatedAt)}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
          {periods.length > 0 && (
            <select
              value={effectivePeriodId}
              onChange={(e) => setSelectedPeriodId(e.target.value)}
              className="text-xs px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-medium"
            >
              {periods.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.month} {p.year} ({p.daysInMonth} Days)
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => setShowSalary((prev) => !prev)}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 rounded-lg hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition-colors"
            aria-pressed={showSalary}
          >
            {showSalary ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            <span>{showSalary ? 'Hide Salary' : 'View Salary'}</span>
          </button>
          <button
            onClick={() => void loadStaffPortalData()}
            disabled={loading}
            title="Refresh latest payroll data"
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          {latestRecord && (
            <button
              onClick={handleDownloadMySlip}
              disabled={!canDownloadLatestSlip}
              title={
                canDownloadLatestSlip
                  ? `Download ${displayMonth} ${displayYear} Salary Slip`
                  : 'Salary slip download unlocks after HR / Super Admin approves and generates it'
              }
              className="flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 rounded-lg hover:bg-slate-800 shadow-sm transition-colors whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Download className="w-3.5 h-3.5" />
              <span>
                {canDownloadLatestSlip
                  ? `Download ${displayMonth} ${displayYear} Salary Slip`
                  : `${displayMonth} ${displayYear} Slip Pending Approval`}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Latest Salary Overview Cards */}
      {liveEstimate && (
        <LiveSalaryCard
          estimate={liveEstimate}
          includePendingLeaves={includePendingLeaves}
          onTogglePendingLeaves={setIncludePendingLeaves}
          onOpenBreakdown={onOpenLiveSalary}
          salaryVisible={showSalary}
          onToggleSalaryVisibility={() => setShowSalary((prev) => !prev)}
        />
      )}

      {/* Live Leave Approval Status */}
      {liveLeaves.length > 0 && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-xs space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-indigo-500" />
              <span>Recent Leave Status (Live)</span>
            </h2>
            <span className="text-[11px] text-slate-400">HR → CEO two-step approval</span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {liveLeaves.slice(0, 5).map((req) => {
              const badge =
                req.status === 'PENDING'
                  ? { label: 'Pending HR', cls: 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300' }
                  : req.status === 'HR_APPROVED'
                  ? { label: 'HR Approved (Awaiting CEO)', cls: 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300' }
                  : req.status === 'APPROVED'
                  ? { label: 'Final Approved', cls: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' }
                  : req.status === 'REJECTED'
                  ? { label: 'Rejected', cls: 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300' }
                  : { label: 'Cancelled', cls: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400' };
              return (
                <div key={req.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">{req.leaveType}</span>
                    <span className="text-slate-500 dark:text-slate-400 truncate">
                      {formatKolkataDate(req.startDate)}
                      {req.endDate !== req.startDate ? ` → ${formatKolkataDate(req.endDate)}` : ''} ({req.days}d)
                    </span>
                  </div>
                  <span className={`px-2 py-0.5 rounded text-[11px] font-medium ${badge.cls}`}>
                    {badge.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {latestRecord ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Net Salary Payable */}
            <div className="bg-indigo-50/70 dark:bg-indigo-950/30 p-5 rounded-xl border border-indigo-200/80 dark:border-indigo-900/60 shadow-xs">
              <div className="text-xs font-semibold text-indigo-700 dark:text-indigo-300 flex items-center justify-between">
                <span>Net Salary Payable</span>
                <Banknote className="w-4 h-4 text-indigo-600" />
              </div>
              <div className="mt-2 text-2xl font-bold tracking-tight text-indigo-950 dark:text-indigo-100 tabular-nums">
                {maskSalary(latestRecord.netSalary)}
              </div>
              <div className="mt-1 text-[11px] text-indigo-600 dark:text-indigo-400">
                {displayMonth} {displayYear} ({displayDays} Days)
              </div>
            </div>

            {/* Base Monthly Salary */}
            <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
              <div className="text-xs font-medium text-slate-500 flex items-center justify-between">
                <span>Monthly Base Salary</span>
                <Calendar className="w-4 h-4 text-slate-400" />
              </div>
              <div className="mt-2 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 tabular-nums">
                {maskSalary(latestRecord.monthlySalary)}
              </div>
              <div className="mt-1 text-[11px] text-slate-400">
                Per-day basis: {maskSalary(latestRecord.perDaySalary)}
              </div>
            </div>

            {/* Gross Additions */}
            <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
              <div className="text-xs font-medium text-slate-500 flex items-center justify-between">
                <span>Gross Additions</span>
                <TrendingUp className="w-4 h-4 text-emerald-500" />
              </div>
              <div className="mt-2 text-2xl font-bold tracking-tight text-emerald-600 dark:text-emerald-400 tabular-nums">
                {maskSalary(latestRecord.grossAdditions, '+')}
              </div>
              <div className="mt-1 text-[11px] text-slate-400">
                Overtime, holidays, outdoor
              </div>
            </div>

            {/* Total Deductions */}
            <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
              <div className="text-xs font-medium text-slate-500 flex items-center justify-between">
                <span>Total Deductions</span>
                <TrendingDown className="w-4 h-4 text-amber-500" />
              </div>
              <div className="mt-2 text-2xl font-bold tracking-tight text-amber-600 dark:text-amber-400 tabular-nums">
                {maskSalary(latestRecord.totalDeductions, '-')}
              </div>
              <div className="mt-1 text-[11px] text-slate-400">
                LWP, excess leaves, late
              </div>
            </div>
          </div>

          {/* Detailed Statement Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Earnings & Deductions Breakdown Card */}
            <div className="bg-white dark:bg-slate-900 p-6 rounded-xl border border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Salary Component Breakdown ({displayMonth} {displayYear})
                </h2>
                <button
                  type="button"
                  onClick={() => setShowSalary((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors"
                >
                  {showSalary ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  <span>{showSalary ? 'Hide' : 'View'}</span>
                </button>
              </div>

              {showSalary ? (
                <div className="space-y-2 text-xs">
                <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-600 dark:text-slate-400">Monthly Basic</span>
                  <span className="font-semibold tabular-nums">{formatIndianCurrency(latestRecord.monthlySalary)}</span>
                </div>
                {latestRecord.extraPayment > 0 && (
                  <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800 text-emerald-600">
                    <span>Extra Payment / Allowance</span>
                    <span className="font-semibold tabular-nums">+{formatIndianCurrency(latestRecord.extraPayment)}</span>
                  </div>
                )}
                {latestRecord.extraHoursPayment > 0 && (
                  <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800 text-emerald-600">
                    <span>Overtime ({latestRecord.extraHours} hrs @ ₹{rules.extraHoursRatePerHour}/hr)</span>
                    <span className="font-semibold tabular-nums">+{formatIndianCurrency(latestRecord.extraHoursPayment)}</span>
                  </div>
                )}
                {(latestRecord.extraHoursClaim || 0) > 0 && (
                  <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800 text-emerald-600">
                    <span>Extra Hours Claim</span>
                    <span className="font-semibold tabular-nums">+{formatIndianCurrency(latestRecord.extraHoursClaim || 0)}</span>
                  </div>
                )}
                {latestRecord.holidayDayPayment > 0 && (
                  <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800 text-emerald-600">
                    <span>Full Holiday Work ({latestRecord.holidayWorkingDays} days @ {rules.holidayWorkingDayMultiplier}x)</span>
                    <span className="font-semibold tabular-nums">+{formatIndianCurrency(latestRecord.holidayDayPayment)}</span>
                  </div>
                )}
                {latestRecord.outdoorPayment > 0 && (
                  <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800 text-emerald-600">
                    <span>Outdoor Duty Allowance ({latestRecord.outdoorWorkingDays} days @ ₹{rules.outdoorWorkRatePerDay}/day)</span>
                    <span className="font-semibold tabular-nums">+{formatIndianCurrency(latestRecord.outdoorPayment)}</span>
                  </div>
                )}
                {(latestRecord.outstationNightStayPayment || 0) > 0 && (
                  <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800 text-emerald-600">
                    <span>Outdoor Night Stay ({latestRecord.outstationNightStayDays || 0} nights @ ₹{rules.outstationNightStayRate ?? 500}/night)</span>
                    <span className="font-semibold tabular-nums">+{formatIndianCurrency(latestRecord.outstationNightStayPayment || 0)}</span>
                  </div>
                )}
                {(latestRecord.outdoorClaim || 0) > 0 && (
                  <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800 text-emerald-600">
                    <span>Outdoor Claim</span>
                    <span className="font-semibold tabular-nums">+{formatIndianCurrency(latestRecord.outdoorClaim || 0)}</span>
                  </div>
                )}
                {latestRecord.holidayHourlyPayment > 0 && (
                  <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800 text-emerald-600">
                    <span>Holiday Hourly ({latestRecord.holidayWorkingHours} hrs @ ₹{rules.holidayHourlyRate}/hr)</span>
                    <span className="font-semibold tabular-nums">+{formatIndianCurrency(latestRecord.holidayHourlyPayment)}</span>
                  </div>
                )}
                {(latestRecord.expenseClaimsTotal || 0) > 0 && (
                  <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800 text-emerald-600">
                    <span>Approved Expenses &amp; Incentives</span>
                    <span className="font-semibold tabular-nums">+{formatIndianCurrency(latestRecord.expenseClaimsTotal || 0)}</span>
                  </div>
                )}
                {latestRecord.lwpDeduction > 0 && (
                  <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800 text-amber-600">
                    <span>Leave Without Pay (LWP: {latestRecord.lwpDays} days)</span>
                    <span className="font-semibold tabular-nums">-{formatIndianCurrency(latestRecord.lwpDeduction)}</span>
                  </div>
                )}
                {latestRecord.excessCLDeduction > 0 && (
                  <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800 text-amber-600">
                    <span>Excess Casual Leave ({latestRecord.excessCLDays} days beyond {rules.clAllowedPerMonth} allowed)</span>
                    <span className="font-semibold tabular-nums">-{formatIndianCurrency(latestRecord.excessCLDeduction)}</span>
                  </div>
                )}
                {latestRecord.extraELDeduction > 0 && (
                  <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800 text-amber-600">
                    <span>Excess Emergency Leave ({latestRecord.extraELCount} count @ {rules.excessELMultiplier}x)</span>
                    <span className="font-semibold tabular-nums">-{formatIndianCurrency(latestRecord.extraELDeduction)}</span>
                  </div>
                )}
                {latestRecord.lateDeduction > 0 && (
                  <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800 text-amber-600">
                    <span>Late Arrivals Penalty ({latestRecord.chargeableLateDays} days)</span>
                    <span className="font-semibold tabular-nums">-{formatIndianCurrency(latestRecord.lateDeduction)}</span>
                  </div>
                )}
                {latestRecord.extraBreakDeduction > 0 && (
                  <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800 text-amber-600">
                    <span>Extra Break Duration ({latestRecord.extraBreakHours} hrs @ ₹{rules.extraBreakRatePerHour}/hr)</span>
                    <span className="font-semibold tabular-nums">-{formatIndianCurrency(latestRecord.extraBreakDeduction)}</span>
                  </div>
                )}
                {latestRecord.earlyLeaveDeduction > 0 && (
                  <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800 text-amber-600">
                    <span>Early Departure ({latestRecord.earlyLeaveHours} hrs @ ₹{rules.earlyLeaveRatePerHour}/hr)</span>
                    <span className="font-semibold tabular-nums">-{formatIndianCurrency(latestRecord.earlyLeaveDeduction)}</span>
                  </div>
                )}
                <div className="flex justify-between py-1.5 border-t border-slate-200 dark:border-slate-700 text-emerald-700 dark:text-emerald-400 font-semibold">
                  <span>Total Additions</span>
                  <span className="tabular-nums">+{formatIndianCurrency(latestRecord.grossAdditions)}</span>
                </div>
                <div className="flex justify-between py-1.5 text-amber-700 dark:text-amber-400 font-semibold">
                  <span>Total Deductions</span>
                  <span className="tabular-nums">-{formatIndianCurrency(latestRecord.totalDeductions)}</span>
                </div>
                <div className="flex justify-between pt-2 border-t border-slate-200 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-slate-100">
                  <span>Net Salary Payable</span>
                  <span className="tabular-nums">{formatIndianCurrency(latestRecord.netSalary)}</span>
                </div>
              </div>
              ) : (
                <div className="py-10 px-4 rounded-lg border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 flex flex-col items-center justify-center text-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-indigo-50 dark:bg-indigo-950/60 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                    <EyeOff className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      Salary details are hidden for privacy
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      Click below to view your salary breakdown.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowSalary(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-xs transition-colors"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>View Salary</span>
                  </button>
                </div>
              )}
            </div>

            {/* Attendance & Compliance Summary */}
            <div className="bg-white dark:bg-slate-900 p-6 rounded-xl border border-slate-200 dark:border-slate-800 space-y-4">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Attendance & Permissions Log
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-100 dark:border-slate-700">
                  <div className="text-slate-400">Casual Leave (CL)</div>
                  <div className="font-bold text-slate-800 dark:text-slate-200 mt-0.5">
                    {latestRecord.clDays || 0} / {rules.clAllowedPerMonth} Allowed
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-100 dark:border-slate-700">
                  <div className="text-slate-400">Emergency Leave (EL)</div>
                  <div className="font-bold text-slate-800 dark:text-slate-200 mt-0.5">
                    {latestRecord.elCount || 0} / {rules.elAllowedWithinCL} Allowed
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-100 dark:border-slate-700">
                  <div className="text-slate-400">Late Count (Within 15m)</div>
                  <div className="font-bold text-slate-800 dark:text-slate-200 mt-0.5">
                    {latestRecord.lateCount || 0} ({rules.lateAllowedGrace} Grace)
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-100 dark:border-slate-700">
                  <div className="text-slate-400">LWP / Early Lv / Extra Brk</div>
                  <div className="font-bold text-slate-800 dark:text-slate-200 mt-0.5 tabular-nums">
                    {latestRecord.lwpDays || 0}d · {latestRecord.earlyLeaveHours || 0}h · {latestRecord.extraBreakHours || 0}h
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-100 dark:border-slate-700">
                  <div className="text-slate-400">OT / Hol / Outdoor / Night / Extra</div>
                  <div className="font-bold text-slate-800 dark:text-slate-200 mt-0.5 tabular-nums">
                    {latestRecord.extraHours || 0}h · {latestRecord.holidayWorkingDays || 0}d/{latestRecord.holidayWorkingHours || 0}h · {latestRecord.outdoorWorkingDays || 0}d · {latestRecord.outstationNightStayDays || 0}n · {maskSalary(latestRecord.extraPayment || 0)}
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-100 dark:border-slate-700">
                  <div className="text-slate-400">Bank Disbursement</div>
                  <div className="font-bold text-slate-800 dark:text-slate-200 mt-0.5 font-mono">
                    {staffProfile?.accountNumberMasked || 'XXXXXX1234'}
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800 text-xs text-slate-500">
                Salary slips are governed by Topclues Solutions Remuneration Policy v1.0. If you have questions regarding your calculation, please submit an inquiry in the Contact HR tab.
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-12 text-center text-slate-400 text-xs">
          No published salary record found for the current active cycle.
        </div>
      )}

      <PwaInstallGuideCard variant="dashboard" />
    </div>
  );
};
