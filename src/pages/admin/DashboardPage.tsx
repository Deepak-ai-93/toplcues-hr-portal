/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  AlertCircle,
  ArrowUpRight,
  Banknote,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  FileCheck,
  FileText,
  Mail,
  Send,
  TrendingUp,
  UserCheck,
  UserMinus,
  Users
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { PwaInstallGuideCard } from '../../components/pwa/PwaInstallGuideCard';
import { EmailJob, LeaveHandover, LeaveRequest, PayrollPeriod, PayrollRecord, StaffProfile, UserProfile } from '../../types';
import { listEmailJobs, listLeaveHandovers, listLeaveRequests, listPayrollPeriods, listPayrollRecords, listProfiles, listStaff, reviewLeave } from '../../lib/api';
import { formatIndianCurrency, formatKolkataDate } from '../../lib/payrollCalculator';
import { buildStaffLoginRows, summarizeStaffLogins } from '../../lib/staffLoginUtils';
import { subscribeToLeaveRequests, subscribeToStaffLoginStatus } from '../../lib/notificationService';
import { useAuth } from '../../lib/authContext';

interface DashboardPageProps {
  onNavigate: (tab: any) => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({ onNavigate }) => {
  const { role, staffProfile } = useAuth();
  const [periods, setPeriods] = useState<PayrollPeriod[]>([]);
  const [selectedPeriodId, setSelectedPeriodId] = useState<string>('');
  const [period, setPeriod] = useState<PayrollPeriod | null>(null);
  const [records, setRecords] = useState<PayrollRecord[]>([]);
  const [staffList, setStaffList] = useState<StaffProfile[]>([]);
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [emailJobs, setEmailJobs] = useState<EmailJob[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [handoversByRequest, setHandoversByRequest] = useState<Map<string, LeaveHandover[]>>(new Map());
  const [leaveActionId, setLeaveActionId] = useState<string | null>(null);
  const [leaveBanner, setLeaveBanner] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    loadDashboardData(selectedPeriodId || undefined);
  }, [selectedPeriodId]);

  useEffect(() => {
    const unsubscribeLeaves = subscribeToLeaveRequests(() => {
      void listLeaveRequests().then(setLeaveRequests).catch(() => {});
    });
    const unsubscribeLogins = subscribeToStaffLoginStatus(() => {
      void Promise.all([
        listStaff().then(setStaffList).catch(() => {}),
        listProfiles().then(setProfiles).catch(() => {}),
      ]);
    });
    return () => {
      unsubscribeLeaves();
      unsubscribeLogins();
    };
  }, []);

  async function loadDashboardData(requestedPeriodId?: string) {
    setLoading(true);
    try {
      const [loadedPeriods, loadedStaff, loadedProfiles, loadedEmails, loadedLeaves, loadedHandovers] = await Promise.all([
        listPayrollPeriods(),
        listStaff(),
        listProfiles().catch(() => [] as UserProfile[]),
        listEmailJobs(),
        listLeaveRequests().catch(() => [] as LeaveRequest[]),
        listLeaveHandovers().catch(() => [] as LeaveHandover[]),
      ]);

      const groupedHandovers = new Map<string, LeaveHandover[]>();
      for (const h of loadedHandovers) {
        const list = groupedHandovers.get(h.leaveRequestId) ?? [];
        list.push(h);
        groupedHandovers.set(h.leaveRequestId, list);
      }
      setHandoversByRequest(groupedHandovers);
      setPeriods(loadedPeriods);
      setStaffList(loadedStaff);
      setProfiles(loadedProfiles);
      setEmailJobs(loadedEmails);
      setLeaveRequests(loadedLeaves);

      const targetPeriod =
        (requestedPeriodId && loadedPeriods.find((p) => p.id === requestedPeriodId)) ||
        loadedPeriods[0] ||
        null;

      setPeriod(targetPeriod);
      if (targetPeriod) {
        if (targetPeriod.id !== selectedPeriodId) {
          setSelectedPeriodId(targetPeriod.id);
        }
        const loadedRecords = await listPayrollRecords(targetPeriod.id);
        setRecords(loadedRecords);
      } else {
        setRecords([]);
      }
    } catch (err) {
      console.warn('Dashboard data load note:', err);
    } finally {
      setLoading(false);
    }
  }

  const activeStaffCount = staffList.filter((s) => s.status === 'Active').length;
  const inactiveStaffCount = staffList.filter((s) => s.status !== 'Active').length;
  const loginSummary = summarizeStaffLogins(buildStaffLoginRows(staffList, profiles));

  const totalBaseSalary = records.reduce((sum, r) => sum + (r.monthlySalary || 0), 0);
  const totalAdditions = records.reduce((sum, r) => sum + (r.grossAdditions || 0), 0);
  const totalDeductions = records.reduce((sum, r) => sum + (r.totalDeductions || 0), 0);
  const totalNetPayout = records.reduce((sum, r) => sum + (r.netSalary || 0), 0);

  const slipsGeneratedCount = records.filter((r) => r.slipStatus === 'Generated' || r.slipStatus === 'Published').length;
  const emailsSentCount = records.filter((r) => r.emailStatus === 'Sent').length;
  const emailsFailedCount = records.filter((r) => r.emailStatus === 'Failed').length;

  // Department-wise breakdown
  const deptTotals: Record<string, number> = {};
  records.forEach((r) => {
    const dept = r.department || 'General';
    deptTotals[dept] = (deptTotals[dept] || 0) + (r.netSalary || 0);
  });

  const isHr = role === 'HR';
  const isCeo = role === 'SUPER_ADMIN';
  const staffById = new Map(staffList.map((s) => [s.id, s]));
  const openLeaves = leaveRequests.filter((r) => r.status === 'PENDING' || r.status === 'HR_APPROVED');

  async function handleDashboardApproveLeave(request: LeaveRequest) {
    setLeaveActionId(request.id);
    setLeaveBanner(null);
    try {
      await reviewLeave(request.id, 'APPROVE');
      setLeaveBanner(
        isCeo
          ? 'Leave final approved. Progress email sent to Staff, HR, and CEO.'
          : 'Leave approved by HR and forwarded to CEO for final approval.'
      );
      const refreshed = await listLeaveRequests();
      setLeaveRequests(refreshed);
    } catch (err) {
      setLeaveBanner(err instanceof Error ? err.message : 'Failed to approve leave request.');
    } finally {
      setLeaveActionId(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-slate-200 dark:border-slate-800">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              {role === 'SUPER_ADMIN' ? 'Super Admin Dashboard' : 'HR Dashboard'}
            </h1>
            {staffProfile?.employeeCode && (
              <span className="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-mono text-xs font-semibold">
                {staffProfile.employeeCode}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Real-time monthly compensation, attendance metrics, and salary distribution
            {period ? ` for ${period.month} ${period.year}` : ''}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {periods.length > 0 && (
            <select
              value={selectedPeriodId}
              onChange={(e) => setSelectedPeriodId(e.target.value)}
              className="text-xs px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-medium"
            >
              {periods.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.month} {p.year}
                </option>
              ))}
            </select>
          )}
          <button
            onClick={() => onNavigate('payroll')}
            className="px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shadow-sm"
          >
            Manage Payroll Inputs
          </button>
          <button
            onClick={() => onNavigate('salary-slips')}
            className="px-3.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            View Slips
          </button>
          <button
            onClick={() => onNavigate('staff-login-status')}
            className="px-3.5 py-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-950/60 transition-colors whitespace-nowrap"
          >
            Staff Login Status (Temp)
          </button>
        </div>
      </div>

      {/* KPI Summary Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-3">
        {/* Active Staff */}
        <button
          type="button"
          onClick={() => onNavigate('staff-login-status')}
          className="text-left bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors cursor-pointer"
        >
          <div className="text-[11px] font-medium text-slate-500 flex items-center justify-between">
            <span>Active Staff</span>
            <Users className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-2 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 tabular-nums">
            {activeStaffCount}
          </div>
          <div className="mt-1 text-[11px] text-slate-400 flex items-center justify-between gap-1">
            <span>{loginSummary.activeLoggedInCount} logged in · {inactiveStaffCount} inactive</span>
            <span className="text-indigo-600 dark:text-indigo-400 font-medium">View list</span>
          </div>
        </button>

        {/* Total Monthly Base */}
        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
          <div className="text-[11px] font-medium text-slate-500 flex items-center justify-between">
            <span>Total Base Salary</span>
            <Building2 className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-2 text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 tabular-nums truncate">
            {formatIndianCurrency(totalBaseSalary)}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">Fixed monthly committed</div>
        </div>

        {/* Gross Additions */}
        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
          <div className="text-[11px] font-medium text-slate-500 flex items-center justify-between">
            <span>Total Additions</span>
            <ArrowUpRight className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="mt-2 text-lg font-bold tracking-tight text-emerald-600 dark:text-emerald-400 tabular-nums truncate">
            +{formatIndianCurrency(totalAdditions)}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">Overtime, holidays, outdoor</div>
        </div>

        {/* Total Deductions */}
        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
          <div className="text-[11px] font-medium text-slate-500 flex items-center justify-between">
            <span>Total Deductions</span>
            <AlertCircle className="w-4 h-4 text-amber-500" />
          </div>
          <div className="mt-2 text-lg font-bold tracking-tight text-amber-600 dark:text-amber-400 tabular-nums truncate">
            -{formatIndianCurrency(totalDeductions)}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">LWP, excess leave, late</div>
        </div>

        {/* Total Net Payout */}
        <div className="bg-indigo-50/70 dark:bg-indigo-950/30 p-4 rounded-xl border border-indigo-200/80 dark:border-indigo-800/60 shadow-xs">
          <div className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 flex items-center justify-between">
            <span>Net Payout</span>
            <Banknote className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="mt-2 text-xl font-bold tracking-tight text-indigo-950 dark:text-indigo-100 tabular-nums truncate">
            {formatIndianCurrency(totalNetPayout)}
          </div>
          <div className="mt-1 text-[11px] text-indigo-600 dark:text-indigo-400 font-medium">
            Period: {period?.month || 'July'} {period?.year || 2026}
          </div>
        </div>
      </div>

      {/* Operational Dispatch & Execution Status */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => onNavigate('staff-login-status')}
          className="text-left bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors flex items-center justify-between"
        >
          <div>
            <div className="text-xs text-slate-500 flex items-center gap-1.5">
              <span>Login Members</span>
              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 tabular-nums">
                {loginSummary.loginAdoptionPct}%
              </span>
            </div>
            <div className="text-xl font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
              {loginSummary.activeLoggedInCount} / {loginSummary.activeCount}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              {loginSummary.activeNotLoggedInCount} pending · {loginSummary.recent7DaysCount} active (7d)
            </div>
          </div>
          <div className="w-10 h-10 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 flex items-center justify-center shrink-0">
            <UserCheck className="w-5 h-5" />
          </div>
        </button>

        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <div className="text-xs text-slate-500">Salary Slips Generated</div>
            <div className="text-xl font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
              {slipsGeneratedCount} / {records.length}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">A4 server-side PDFs</div>
          </div>
          <div className="w-10 h-10 rounded-lg bg-blue-50 dark:bg-blue-950/40 text-blue-600 flex items-center justify-center">
            <FileCheck className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <div className="text-xs text-slate-500">Emails Delivered</div>
            <div className="text-xl font-bold text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">
              {emailsSentCount} / {records.length}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">Individual slip delivery</div>
          </div>
          <div className="w-10 h-10 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 flex items-center justify-center">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <div className="text-xs text-slate-500">Delivery Exceptions</div>
            <div className={`text-xl font-bold mt-1 tabular-nums ${emailsFailedCount > 0 ? 'text-red-600' : 'text-slate-700 dark:text-slate-300'}`}>
              {emailsFailedCount}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              {emailsFailedCount > 0 ? 'Action required in queue' : 'All deliveries nominal'}
            </div>
          </div>
          <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 flex items-center justify-center">
            <Mail className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Open Leave Requests Queue (HR Step 1 & CEO Step 2) */}
      {openLeaves.length > 0 && (
        <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Calendar className="w-4 h-4 text-indigo-600" />
                <span>Leave Requests Queue ({openLeaves.length})</span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isHr
                  ? 'Step 1: Approve or review pending staff leave requests before they move to CEO.'
                  : 'Step 2: Review HR-approved leave requests for final CEO approval.'}
              </p>
            </div>
            <button
              onClick={() => onNavigate('leave-requests')}
              className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
            >
              Open Full Leave Queue &rarr;
            </button>
          </div>

          {leaveBanner && (
            <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300">
              {leaveBanner}
            </div>
          )}

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {openLeaves.slice(0, 6).map((req) => {
              const member = staffById.get(req.staffId);
              const canApprove =
                ((req.status === 'PENDING' && isHr) || (req.status === 'HR_APPROVED' && isCeo)) &&
                !(staffProfile && req.staffId === staffProfile.id);

              return (
                <div key={req.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {member?.fullName || req.staffId}{' '}
                      <span className="font-mono text-[11px] text-slate-400">({member?.employeeCode || '—'})</span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      <span className="font-semibold">{req.leaveType}</span> · {formatKolkataDate(req.startDate)} →{' '}
                      {formatKolkataDate(req.endDate)} ({req.days}d) · {req.reason}
                    </div>
                    {(handoversByRequest.get(req.id) ?? []).length > 0 && (
                      <div className="text-[11px] text-indigo-700 dark:text-indigo-300 mt-1">
                        <span className="font-semibold">Handover:</span>{' '}
                        {(handoversByRequest.get(req.id) ?? [])
                          .map((h) => {
                            const assignee = staffById.get(h.assigneeStaffId);
                            return `${assignee?.fullName || h.assigneeStaffId} (${h.taskSummary}) [${h.status}]`;
                          })
                          .join(' · ')}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                        req.status === 'PENDING'
                          ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                          : 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300'
                      }`}
                    >
                      {req.status === 'PENDING' ? 'Pending HR' : 'HR Approved (Pending CEO)'}
                    </span>
                    {canApprove && (
                      <button
                        onClick={() => handleDashboardApproveLeave(req)}
                        disabled={leaveActionId === req.id}
                        className="px-2.5 py-1 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded transition-colors disabled:opacity-50"
                      >
                        {leaveActionId === req.id
                          ? 'Saving...'
                          : isCeo
                          ? 'Final Approve'
                          : 'Approve (HR)'}
                      </button>
                    )}
                    <button
                      onClick={() => onNavigate('leave-requests')}
                      className="px-2.5 py-1 text-xs font-medium text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 rounded"
                    >
                      Review
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Analytics & Department Breakdown Split */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Department Distribution */}
        <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">
            Department Payout Breakdown
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
            Aggregated net payroll distribution across organizational units.
          </p>

          <div className="space-y-3">
            {Object.entries(deptTotals).map(([dept, amount]) => {
              const pct = totalNetPayout > 0 ? Math.round((amount / totalNetPayout) * 100) : 0;
              return (
                <div key={dept} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-medium text-slate-700 dark:text-slate-300">{dept}</span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {formatIndianCurrency(amount)} ({pct}%)
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-indigo-600 rounded-full transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Current Period Snapshot Card */}
        <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Period Status & Governance
              </h2>
              <span className="px-2 py-0.5 rounded text-[11px] font-mono font-medium bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300 border border-blue-200 dark:border-blue-900">
                {period?.status || 'No Period'}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
              {period
                ? `Configured for ${period.daysInMonth} payroll days under rule ${period.ruleVersionId}.`
                : 'No payroll periods created yet. Open Payroll Entry to create one.'}
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
                <div className="text-slate-400 text-[11px]">Period Identifier</div>
                <div className="font-mono font-semibold text-slate-800 dark:text-slate-200 mt-0.5">
                  {period?.id || '—'}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
                <div className="text-slate-400 text-[11px]">Calendar Basis</div>
                <div className="font-mono font-semibold text-slate-800 dark:text-slate-200 mt-0.5">
                  {period ? `${period.daysInMonth} Days` : '—'}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
                <div className="text-slate-400 text-[11px]">Governing Terms</div>
                <div className="font-mono font-semibold text-slate-800 dark:text-slate-200 mt-0.5">
                  v1.0 (01/04/2026)
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
                <div className="text-slate-400 text-[11px]">Financial Year</div>
                <div className="font-mono font-semibold text-slate-800 dark:text-slate-200 mt-0.5">
                  FY 2026-2027
                </div>
              </div>
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <span className="text-xs text-slate-500">Deterministic calculation verified</span>
            {role === 'SUPER_ADMIN' && (
              <button
                onClick={() => onNavigate('reports')}
                className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1"
              >
                Export Monthly Summary Report &rarr;
              </button>
            )}
          </div>
        </div>
      </div>

      <PwaInstallGuideCard variant="dashboard" />
    </div>
  );
};
