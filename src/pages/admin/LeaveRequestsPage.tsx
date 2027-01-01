/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { CalendarX2, CheckCircle, Clock, Pencil, RefreshCw, RotateCcw, Search, Send, XCircle } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LeaveCancellation, LeaveRequest, PayrollRuleConfig, StaffProfile } from '../../types';
import {
  getPayrollRules,
  listLeaveCancellations,
  listLeaveRequests,
  listStaff,
  resendPendingLeaveNotifications,
  reviewLeave,
  reviewLeaveCancellation,
} from '../../lib/api';
import { EditLeaveModal } from '../../components/leave/EditLeaveModal';
import { useAuth } from '../../lib/authContext';
import { subscribeToLeaveRequests } from '../../lib/notificationService';
import { DEFAULT_PAYROLL_RULES, formatKolkataDate } from '../../lib/payrollCalculator';
import { summarizeLeaveBalance } from '../../lib/leaveRules';

const statusStyles: Record<string, string> = {
  PENDING: 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
  HR_APPROVED: 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300',
  APPROVED: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
  REJECTED: 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300',
  CANCELLED: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400',
  WITHDRAWN: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400',
};

const statusLabels: Record<string, string> = {
  PENDING: 'Pending HR',
  HR_APPROVED: 'HR Approved (Pending CEO)',
  APPROVED: 'Final Approved',
  REJECTED: 'Rejected',
  CANCELLED: 'Cancelled',
  WITHDRAWN: 'Withdrawn',
};

function formatMonthLabel(monthKey: string): string {
  const [yearStr, monthStr] = monthKey.split('-');
  const year = parseInt(yearStr, 10);
  const monthIdx = parseInt(monthStr, 10) - 1;
  const names = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  if (!Number.isFinite(year) || !names[monthIdx]) return monthKey;
  return `${names[monthIdx]} ${year}`;
}

export const LeaveRequestsPage: React.FC = () => {
  const { staffProfile, role } = useAuth();
  const isHr = role === 'HR';
  const isCeo = role === 'SUPER_ADMIN';
  const [requests, setRequests] = useState<LeaveRequest[]>([]);
  const [cancellations, setCancellations] = useState<LeaveCancellation[]>([]);
  const [view, setView] = useState<'requests' | 'cancellations'>('requests');
  const [editing, setEditing] = useState<LeaveRequest | null>(null);
  const [reviewingCancel, setReviewingCancel] = useState<LeaveCancellation | null>(null);
  const [cancelReviewNote, setCancelReviewNote] = useState<string>('');
  const [cancelReviewError, setCancelReviewError] = useState<string | null>(null);
  const [cancelReviewSaving, setCancelReviewSaving] = useState<boolean>(false);
  const [staffList, setStaffList] = useState<StaffProfile[]>([]);
  const [rules, setRules] = useState<PayrollRuleConfig>(DEFAULT_PAYROLL_RULES);
  const [loading, setLoading] = useState<boolean>(true);
  const defaultStatusFilter = isCeo ? 'HR_APPROVED' : 'PENDING';
  const statusFilterTouched = useRef(false);
  const cancelStatusFilterTouched = useRef(false);
  const [statusFilter, setStatusFilter] = useState<string>(() => (isCeo ? 'HR_APPROVED' : 'PENDING'));
  const [typeFilter, setTypeFilter] = useState<string>('ALL');
  const [monthFilter, setMonthFilter] = useState<string>('ALL');
  const [departmentFilter, setDepartmentFilter] = useState<string>('ALL');
  const [staffFilter, setStaffFilter] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [cancelStatusFilter, setCancelStatusFilter] = useState<string>(() => (isCeo ? 'HR_APPROVED' : 'PENDING'));
  const [cancelTypeFilter, setCancelTypeFilter] = useState<string>('ALL');
  const [cancelSearchTerm, setCancelSearchTerm] = useState<string>('');

  // Keep default status aligned if role resolves after initial mount (without overriding user choices)
  useEffect(() => {
    if (!statusFilterTouched.current) {
      setStatusFilter(isCeo ? 'HR_APPROVED' : 'PENDING');
    }
    if (!cancelStatusFilterTouched.current) {
      setCancelStatusFilter(isCeo ? 'HR_APPROVED' : 'PENDING');
    }
  }, [isCeo]);
  const [reviewing, setReviewing] = useState<LeaveRequest | null>(null);
  const [reviewNote, setReviewNote] = useState<string>('');
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [reviewingSaving, setReviewingSaving] = useState<boolean>(false);
  const [quickActionId, setQuickActionId] = useState<string | null>(null);
  const [resending, setResending] = useState<boolean>(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    loadRequests();
    const unsubscribe = subscribeToLeaveRequests(() => {
      void loadRequests();
    });
    return () => unsubscribe();
  }, []);

  async function loadRequests() {
    setLoading(true);
    try {
      const [loadedRequests, loadedStaff, loadedRules, loadedCancellations] = await Promise.all([
        listLeaveRequests(),
        listStaff(),
        getPayrollRules(DEFAULT_PAYROLL_RULES.id),
        listLeaveCancellations(),
      ]);
      setRequests(loadedRequests);
      setCancellations(loadedCancellations);
      setStaffList(loadedStaff);
      if (loadedRules) setRules(loadedRules);
      setReviewing((prev) => (prev ? loadedRequests.find((r) => r.id === prev.id) ?? null : null));
    } catch (err) {
      console.warn('Error loading leave requests:', err);
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to load leave requests.',
      });
    } finally {
      setLoading(false);
    }
  }

  const staffById = useMemo(() => new Map(staffList.map((member) => [member.id, member])), [staffList]);
  const currentMonth = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).slice(0, 7);
  const months = useMemo(
    () => Array.from(new Set([currentMonth, ...requests.map((request) => request.leaveMonth)])).filter(Boolean).sort().reverse(),
    [requests, currentMonth]
  );
  const departments = useMemo(
    () => Array.from(new Set(staffList.map((m) => m.department).filter(Boolean))).sort(),
    [staffList]
  );
  const sortedStaffOptions = useMemo(
    () => [...staffList].sort((a, b) => a.fullName.localeCompare(b.fullName)),
    [staffList]
  );

  const filtered = requests.filter((request) => {
    const staff = staffById.get(request.staffId);
    const haystack = `${staff?.fullName || ''} ${staff?.employeeCode || ''} ${staff?.department || ''} ${request.reason}`.toLowerCase();
    const matchesSearch = !searchTerm || haystack.includes(searchTerm.toLowerCase());
    const matchesStatus = statusFilter === 'ALL' || request.status === statusFilter;
    const matchesType =
      typeFilter === 'ALL'
        ? true
        : typeFilter === 'HOURLY'
        ? request.leaveDuration === 'HOURLY'
        : request.leaveDuration !== 'HOURLY' && request.leaveType === typeFilter;
    const matchesMonth = monthFilter === 'ALL' || request.leaveMonth === monthFilter;
    const matchesDepartment = departmentFilter === 'ALL' || staff?.department === departmentFilter;
    const matchesStaff = staffFilter === 'ALL' || request.staffId === staffFilter;
    return matchesSearch && matchesStatus && matchesType && matchesMonth && matchesDepartment && matchesStaff;
  });

  const hasActiveRequestFilters =
    statusFilter !== defaultStatusFilter ||
    typeFilter !== 'ALL' ||
    monthFilter !== 'ALL' ||
    departmentFilter !== 'ALL' ||
    staffFilter !== 'ALL' ||
    searchTerm.trim().length > 0;

  function resetRequestFilters() {
    statusFilterTouched.current = false;
    setStatusFilter(defaultStatusFilter);
    setTypeFilter('ALL');
    setMonthFilter('ALL');
    setDepartmentFilter('ALL');
    setStaffFilter('ALL');
    setSearchTerm('');
  }

  const pendingCount = requests.filter((request) => request.status === 'PENDING').length;
  const hrApprovedCount = requests.filter((request) => request.status === 'HR_APPROVED').length;
  const approvedCount = requests.filter((request) => request.status === 'APPROVED').length;
  const approvedThisMonth = requests.filter(
    (request) => request.status === 'APPROVED' && request.leaveMonth === currentMonth
  ).length;
  const rejectedCount = requests.filter((request) => request.status === 'REJECTED').length;
  const cancelledCount = requests.filter((request) => request.status === 'CANCELLED').length;

  function openReview(request: LeaveRequest) {
    setReviewing(request);
    setReviewNote('');
    setReviewError(null);
  }

  async function handleDecision(decision: 'APPROVE' | 'REJECT') {
    if (!reviewing) return;
    if (decision === 'REJECT' && !reviewNote.trim()) {
      setReviewError('A rejection note is required.');
      return;
    }

    setReviewingSaving(true);
    setReviewError(null);
    try {
      await reviewLeave(reviewing.id, decision, reviewNote.trim() || undefined);
      setReviewing(null);
      await loadRequests();
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Failed to review leave request.');
    } finally {
      setReviewingSaving(false);
    }
  }

  async function handleQuickApprove(request: LeaveRequest) {
    setQuickActionId(request.id);
    setBanner(null);
    try {
      await reviewLeave(request.id, 'APPROVE');
      setBanner({
        type: 'success',
        text: isCeo
          ? 'Leave request final approved. Notification sent to Staff and HR.'
          : 'Leave request approved by HR and forwarded to CEO for final approval.',
      });
      await loadRequests();
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to approve leave request.',
      });
    } finally {
      setQuickActionId(null);
    }
  }

  const isSelfLeave = (staffId: string) => !!staffProfile && staffId === staffProfile.id;
  const canEditRequest = (request: LeaveRequest) =>
    !isSelfLeave(request.staffId) &&
    ((isHr && (request.status === 'PENDING' || request.status === 'HR_APPROVED')) ||
      (isCeo && request.status !== 'CANCELLED'));
  const canReviewCancellation = (row: LeaveCancellation) =>
    !isSelfLeave(row.staffId) &&
    ((row.status === 'PENDING' && isHr) || (row.status === 'HR_APPROVED' && isCeo));
  const openCancellations = cancellations.filter(
    (row) => row.status === 'PENDING' || row.status === 'HR_APPROVED'
  );
  const pendingCancelCount = openCancellations.filter((row) => row.status === 'PENDING').length;
  const hrApprovedCancelCount = openCancellations.filter((row) => row.status === 'HR_APPROVED').length;
  const approvedCancelCount = cancellations.filter((row) => row.status === 'APPROVED').length;
  const rejectedCancelCount = cancellations.filter((row) => row.status === 'REJECTED').length;
  const withdrawnCancelCount = cancellations.filter((row) => row.status === 'WITHDRAWN').length;

  const filteredCancellations = cancellations.filter((row) => {
    const staff = staffById.get(row.staffId);
    const haystack = `${staff?.fullName || ''} ${staff?.employeeCode || ''} ${row.reason}`.toLowerCase();
    const matchesSearch = !cancelSearchTerm || haystack.includes(cancelSearchTerm.toLowerCase());
    const matchesStatus = cancelStatusFilter === 'ALL' || row.status === cancelStatusFilter;
    const matchesType =
      cancelTypeFilter === 'ALL'
        ? true
        : cancelTypeFilter === 'HOURLY'
        ? row.leaveDuration === 'HOURLY'
        : row.leaveDuration !== 'HOURLY' && row.leaveType === cancelTypeFilter;
    return matchesSearch && matchesStatus && matchesType;
  });

  const hasActiveCancelFilters =
    cancelStatusFilter !== defaultStatusFilter ||
    cancelTypeFilter !== 'ALL' ||
    cancelSearchTerm.trim().length > 0;

  function resetCancelFilters() {
    cancelStatusFilterTouched.current = false;
    setCancelStatusFilter(defaultStatusFilter);
    setCancelTypeFilter('ALL');
    setCancelSearchTerm('');
  }

  function openCancelReview(row: LeaveCancellation) {
    setReviewingCancel(row);
    setCancelReviewNote('');
    setCancelReviewError(null);
  }

  async function handleCancelDecision(decision: 'APPROVE' | 'REJECT') {
    if (!reviewingCancel) return;
    if (decision === 'REJECT' && !cancelReviewNote.trim()) {
      setCancelReviewError('A rejection note is required.');
      return;
    }
    setCancelReviewSaving(true);
    setCancelReviewError(null);
    try {
      await reviewLeaveCancellation(reviewingCancel.id, decision, cancelReviewNote.trim() || undefined);
      setReviewingCancel(null);
      setBanner({
        type: 'success',
        text:
          decision === 'REJECT'
            ? 'Leave cancellation rejected. Staff notified.'
            : isCeo
            ? 'Leave cancellation final approved. Leave dates/balance/points adjusted and Staff notified.'
            : 'Leave cancellation approved by HR and forwarded to CEO for final approval.',
      });
      await loadRequests();
    } catch (err) {
      setCancelReviewError(err instanceof Error ? err.message : 'Failed to review cancellation.');
    } finally {
      setCancelReviewSaving(false);
    }
  }

  async function handleResendAlerts() {
    setResending(true);
    setBanner(null);
    try {
      const count = await resendPendingLeaveNotifications();
      setBanner({
        type: 'success',
        text:
          count > 0
            ? `Re-sent ${count} leave request alert(s) to HR.`
            : 'No open Pending or HR-Approved leave requests to resend.',
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to resend leave alerts.',
      });
    } finally {
      setResending(false);
    }
  }

  const reviewBalance = reviewing
    ? summarizeLeaveBalance(
        requests.filter((request) => request.staffId === reviewing.staffId),
        rules,
        reviewing.leaveMonth
      )
    : null;
  const reviewIsSelf = !!reviewing && !!staffProfile && reviewing.staffId === staffProfile.id;
  const canActorReview =
    !!reviewing &&
    !reviewIsSelf &&
    ((reviewing.status === 'PENDING' && isHr) ||
      (reviewing.status === 'HR_APPROVED' && isCeo));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Leave Requests
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Review CL, EL, and LWP applications. Pending and approved days count toward monthly balances.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleResendAlerts}
            disabled={resending}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-900 rounded-lg hover:bg-indigo-100 disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{resending ? 'Sending...' : 'Resend Alerts to HR & CEO'}</span>
          </button>
          <button
            onClick={loadRequests}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={`p-3 rounded-xl border text-xs font-medium ${
            banner.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
              : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
          }`}
        >
          {banner.text}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={() => setView('requests')}
          className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
            view === 'requests'
              ? 'bg-indigo-600 text-white border-indigo-600'
              : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50'
          }`}
        >
          Leave Requests
        </button>
        <button
          onClick={() => setView('cancellations')}
          className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
            view === 'cancellations'
              ? 'bg-indigo-600 text-white border-indigo-600'
              : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50'
          }`}
        >
          <CalendarX2 className="w-3.5 h-3.5" />
          <span>Cancellations</span>
          {openCancellations.length > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] leading-none">
              {openCancellations.length}
            </span>
          )}
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => {
            setView('requests');
            statusFilterTouched.current = true;
            setStatusFilter('PENDING');
          }}
          className={`text-left bg-white dark:bg-slate-900 p-4 rounded-xl border transition-colors ${
            view === 'requests' && statusFilter === 'PENDING'
              ? 'border-amber-400 ring-1 ring-amber-400/50'
              : 'border-slate-200 dark:border-slate-800 hover:border-amber-300'
          }`}
        >
          <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-amber-500" /> Pending HR
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums">{pendingCount}</div>
        </button>
        <button
          type="button"
          onClick={() => {
            setView('requests');
            statusFilterTouched.current = true;
            setStatusFilter('HR_APPROVED');
          }}
          className={`text-left bg-white dark:bg-slate-900 p-4 rounded-xl border transition-colors ${
            view === 'requests' && statusFilter === 'HR_APPROVED'
              ? 'border-sky-400 ring-1 ring-sky-400/50'
              : 'border-slate-200 dark:border-slate-800 hover:border-sky-300'
          }`}
        >
          <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-sky-500" /> HR Approved (Pending CEO)
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums">{hrApprovedCount}</div>
        </button>
        <button
          type="button"
          onClick={() => {
            setView('requests');
            statusFilterTouched.current = true;
            setStatusFilter('APPROVED');
            setMonthFilter(currentMonth);
          }}
          className={`text-left bg-white dark:bg-slate-900 p-4 rounded-xl border transition-colors ${
            view === 'requests' && statusFilter === 'APPROVED' && monthFilter === currentMonth
              ? 'border-emerald-400 ring-1 ring-emerald-400/50'
              : 'border-slate-200 dark:border-slate-800 hover:border-emerald-300'
          }`}
        >
          <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <CheckCircle className="w-3.5 h-3.5 text-emerald-500" /> Final Approved this month
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums">{approvedThisMonth}</div>
        </button>
        <button
          type="button"
          onClick={() => {
            setView('requests');
            statusFilterTouched.current = true;
            setStatusFilter('REJECTED');
          }}
          className={`text-left bg-white dark:bg-slate-900 p-4 rounded-xl border transition-colors ${
            view === 'requests' && statusFilter === 'REJECTED'
              ? 'border-red-400 ring-1 ring-red-400/50'
              : 'border-slate-200 dark:border-slate-800 hover:border-red-300'
          }`}
        >
          <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <XCircle className="w-3.5 h-3.5 text-red-500" /> Rejected
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums">{rejectedCount}</div>
        </button>
      </div>

      {view === 'requests' ? (
        <>
      <div className="bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search by staff, code, department, or reason..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder-slate-400"
            />
          </div>
          <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <span>
              Showing <strong className="text-slate-900 dark:text-slate-100">{filtered.length}</strong> of {requests.length}
            </span>
            {hasActiveRequestFilters && (
              <button
                type="button"
                onClick={resetRequestFilters}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40"
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
              Status
            </label>
            <select
              aria-label="Filter leave requests by status"
              value={statusFilter}
              onChange={(e) => {
                statusFilterTouched.current = true;
                setStatusFilter(e.target.value);
              }}
              className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium"
            >
              <option value="ALL">All Statuses ({requests.length})</option>
              <option value="PENDING">Pending HR ({pendingCount})</option>
              <option value="HR_APPROVED">HR Approved • Pending CEO ({hrApprovedCount})</option>
              <option value="APPROVED">Final Approved ({approvedCount})</option>
              <option value="REJECTED">Rejected ({rejectedCount})</option>
              <option value="CANCELLED">Cancelled ({cancelledCount})</option>
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
              Leave Type
            </label>
            <select
              aria-label="Filter leave requests by type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium"
            >
              <option value="ALL">All Types</option>
              <option value="CL">CL (Casual Leave)</option>
              <option value="EL">EL (Earned Leave)</option>
              <option value="LWP">LWP (Without Pay)</option>
              <option value="HOURLY">Hourly Leave</option>
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
              Month
            </label>
            <select
              aria-label="Filter leave requests by month"
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
              className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium"
            >
              <option value="ALL">All Months</option>
              {months.map((month) => (
                <option key={month} value={month}>
                  {formatMonthLabel(month)}
                  {month === currentMonth ? ' (Current)' : ''}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
              Department
            </label>
            <select
              aria-label="Filter leave requests by department"
              value={departmentFilter}
              onChange={(e) => {
                setDepartmentFilter(e.target.value);
                setStaffFilter('ALL');
              }}
              className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium"
            >
              <option value="ALL">All Departments</option>
              {departments.map((dept) => (
                <option key={dept} value={dept}>
                  {dept}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
              Employee
            </label>
            <select
              aria-label="Filter leave requests by employee"
              value={staffFilter}
              onChange={(e) => setStaffFilter(e.target.value)}
              className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium"
            >
              <option value="ALL">All Employees</option>
              {sortedStaffOptions
                .filter((s) => departmentFilter === 'ALL' || s.department === departmentFilter)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName} ({s.employeeCode})
                  </option>
                ))}
            </select>
          </div>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs whitespace-nowrap">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-3 px-4 font-semibold">Staff</th>
                <th className="py-3 px-4 font-semibold">Type</th>
                <th className="py-3 px-4 font-semibold">Dates</th>
                <th className="py-3 px-4 font-semibold text-right">Days</th>
                <th className="py-3 px-4 font-semibold">Month</th>
                <th className="py-3 px-4 font-semibold">Applied</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400">
                    Loading leave requests...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400">
                    No leave requests match the current filters.
                  </td>
                </tr>
              ) : (
                filtered.map((request) => {
                  const staff = staffById.get(request.staffId);
                  return (
                    <tr key={request.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {staff?.fullName || request.staffId}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400">
                          {staff?.employeeCode || '—'}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono font-semibold">
                        {request.leaveDuration === 'HOURLY' ? 'HOURLY' : request.leaveType}
                      </td>
                      <td className="py-3 px-4 text-[11px] text-slate-600 dark:text-slate-400">
                        {formatKolkataDate(request.startDate)} → {formatKolkataDate(request.endDate)}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums">
                        {request.leaveDuration === 'HOURLY'
                          ? `${request.leaveHours ?? 0} hr`
                          : request.days}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px]">{request.leaveMonth}</td>
                      <td className="py-3 px-4 text-[11px] text-slate-500">
                        {request.appliedOnBehalf ? 'On behalf' : 'Self'} · {request.appliedByEmail}
                      </td>
                      <td className="py-3 px-4">
                        <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-medium ${statusStyles[request.status] || statusStyles.PENDING}`}>
                          {statusLabels[request.status] || request.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {((request.status === 'PENDING' && isHr) || (request.status === 'HR_APPROVED' && isCeo)) &&
                            !(staffProfile && request.staffId === staffProfile.id) && (
                              <>
                                <button
                                  onClick={() => openReview(request)}
                                  disabled={quickActionId === request.id}
                                  className="px-2.5 py-1 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/40 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-900 rounded transition-colors disabled:opacity-50"
                                >
                                  Review
                                </button>
                                <button
                                  onClick={() => handleQuickApprove(request)}
                                  disabled={quickActionId === request.id}
                                  className="px-2.5 py-1 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded transition-colors disabled:opacity-50"
                                >
                                  {quickActionId === request.id
                                    ? 'Saving...'
                                    : isCeo
                                    ? 'Final Approve'
                                    : 'Approve'}
                                </button>
                                <button
                                  onClick={() => openReview(request)}
                                  disabled={quickActionId === request.id}
                                  className="px-2.5 py-1 text-xs font-semibold text-red-600 bg-red-50 hover:bg-red-100 dark:bg-red-950/40 dark:hover:bg-red-950/60 border border-red-200 dark:border-red-900 rounded transition-colors disabled:opacity-50"
                                >
                                  Not Approve
                                </button>
                              </>
                            )}
                          {canEditRequest(request) && (
                            <button
                              onClick={() => setEditing(request)}
                              disabled={quickActionId === request.id}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/40 dark:text-sky-300 border border-sky-200 dark:border-sky-900 rounded transition-colors disabled:opacity-50"
                            >
                              <Pencil className="w-3 h-3" />
                              Edit
                            </button>
                          )}
                          {!(((request.status === 'PENDING' && isHr) || (request.status === 'HR_APPROVED' && isCeo)) &&
                            !(staffProfile && request.staffId === staffProfile.id)) && (
                            <button
                              onClick={() => openReview(request)}
                              className="px-2.5 py-1 text-xs font-medium text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 rounded transition-colors"
                            >
                              View
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
        </>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-amber-500" /> Pending HR
              </div>
              <div className="mt-1 text-2xl font-bold tabular-nums">{pendingCancelCount}</div>
            </div>
            <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-sky-500" /> HR Approved (Pending CEO)
              </div>
              <div className="mt-1 text-2xl font-bold tabular-nums">{hrApprovedCancelCount}</div>
            </div>
            <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                <CalendarX2 className="w-3.5 h-3.5 text-rose-500" /> Total Cancellations
              </div>
              <div className="mt-1 text-2xl font-bold tabular-nums">{cancellations.length}</div>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search cancellations by staff, code, or reason..."
                  value={cancelSearchTerm}
                  onChange={(e) => setCancelSearchTerm(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder-slate-400"
                />
              </div>
              <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <span>
                  Showing <strong className="text-slate-900 dark:text-slate-100">{filteredCancellations.length}</strong> of {cancellations.length}
                </span>
                {hasActiveCancelFilters && (
                  <button
                    type="button"
                    onClick={resetCancelFilters}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-w-lg">
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                  Cancellation Status
                </label>
                <select
                  aria-label="Filter cancellations by status"
                  value={cancelStatusFilter}
                  onChange={(e) => {
                    cancelStatusFilterTouched.current = true;
                    setCancelStatusFilter(e.target.value);
                  }}
                  className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium"
                >
                  <option value="ALL">All Statuses ({cancellations.length})</option>
                  <option value="PENDING">Pending HR ({pendingCancelCount})</option>
                  <option value="HR_APPROVED">HR Approved • Pending CEO ({hrApprovedCancelCount})</option>
                  <option value="APPROVED">Final Approved ({approvedCancelCount})</option>
                  <option value="REJECTED">Rejected ({rejectedCancelCount})</option>
                  <option value="WITHDRAWN">Withdrawn ({withdrawnCancelCount})</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                  Leave Type
                </label>
                <select
                  aria-label="Filter cancellations by leave type"
                  value={cancelTypeFilter}
                  onChange={(e) => setCancelTypeFilter(e.target.value)}
                  className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium"
                >
                  <option value="ALL">All Types</option>
                  <option value="CL">CL (Casual Leave)</option>
                  <option value="EL">EL (Earned Leave)</option>
                  <option value="LWP">LWP (Without Pay)</option>
                  <option value="HOURLY">Hourly Leave</option>
                </select>
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs whitespace-nowrap">
                <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Staff</th>
                    <th className="py-3 px-4 font-semibold">Leave</th>
                    <th className="py-3 px-4 font-semibold">Cancel Dates</th>
                    <th className="py-3 px-4 font-semibold text-right">Cancelling</th>
                    <th className="py-3 px-4 font-semibold">Reason</th>
                    <th className="py-3 px-4 font-semibold">Status</th>
                    <th className="py-3 px-4 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {loading ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-400">
                        Loading cancellation requests...
                      </td>
                    </tr>
                  ) : filteredCancellations.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-400">
                        {cancellations.length === 0
                          ? 'No leave cancellation requests yet.'
                          : 'No cancellation requests match the current filters.'}
                      </td>
                    </tr>
                  ) : (
                    filteredCancellations.map((row) => {
                      const staff = staffById.get(row.staffId);
                      const source = requests.find((r) => r.id === row.leaveRequestId);
                      return (
                        <tr key={row.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                          <td className="py-3 px-4">
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {staff?.fullName || row.staffId}
                            </div>
                            <div className="text-[11px] font-mono text-slate-400">
                              {staff?.employeeCode || '—'}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-[11px] text-slate-600 dark:text-slate-400">
                            <span className="font-mono font-semibold">
                              {row.leaveDuration === 'HOURLY' ? 'HOURLY' : row.leaveType}
                            </span>
                            {source && (
                              <div>
                                {formatKolkataDate(source.startDate)} → {formatKolkataDate(source.endDate)}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-[11px] text-slate-600 dark:text-slate-400">
                            {formatKolkataDate(row.cancelStartDate)} → {formatKolkataDate(row.cancelEndDate)}
                          </td>
                          <td className="py-3 px-4 text-right tabular-nums">
                            {row.leaveDuration === 'HOURLY'
                              ? `${row.cancelHours ?? row.leaveHours ?? 0} hr`
                              : `${row.cancelDays} day(s)`}
                          </td>
                          <td className="py-3 px-4 text-[11px] text-slate-600 dark:text-slate-400 max-w-[220px] truncate" title={row.reason}>
                            {row.reason}
                          </td>
                          <td className="py-3 px-4">
                            <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-medium ${statusStyles[row.status] || statusStyles.PENDING}`}>
                              {statusLabels[row.status] || row.status}
                            </span>
                            {(row.hrReviewedBy || row.ceoReviewedBy) && (
                              <div className="text-[10px] text-slate-400 mt-0.5">
                                {row.hrReviewedBy ? `HR: ${row.hrReviewedBy}` : ''}
                                {row.ceoReviewedBy ? ` · CEO: ${row.ceoReviewedBy}` : ''}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                onClick={() => openCancelReview(row)}
                                className="px-2.5 py-1 text-xs font-medium text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 rounded transition-colors"
                              >
                                {canReviewCancellation(row) ? 'Review' : 'View'}
                              </button>
                              {canReviewCancellation(row) && (
                                <button
                                  onClick={async () => {
                                    setQuickActionId(row.id);
                                    setBanner(null);
                                    try {
                                      await reviewLeaveCancellation(row.id, 'APPROVE');
                                      setBanner({
                                        type: 'success',
                                        text: isCeo
                                          ? 'Cancellation final approved. Leave dates/balance/points adjusted and Staff notified.'
                                          : 'Cancellation approved by HR and forwarded to CEO for final approval.',
                                      });
                                      await loadRequests();
                                    } catch (err) {
                                      setBanner({
                                        type: 'error',
                                        text: err instanceof Error ? err.message : 'Failed to approve cancellation.',
                                      });
                                    } finally {
                                      setQuickActionId(null);
                                    }
                                  }}
                                  disabled={quickActionId === row.id}
                                  className="px-2.5 py-1 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded transition-colors disabled:opacity-50"
                                >
                                  {quickActionId === row.id
                                    ? 'Saving...'
                                    : isCeo
                                    ? 'Final Approve'
                                    : 'Approve'}
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {editing && (
        <EditLeaveModal
          request={editing}
          staffName={staffById.get(editing.staffId)?.fullName || editing.staffId}
          actorRole={isCeo ? 'SUPER_ADMIN' : 'HR'}
          onClose={() => setEditing(null)}
          onSaved={(message) => {
            setEditing(null);
            setBanner({ type: 'success', text: message });
            void loadRequests();
          }}
        />
      )}

      {reviewingCancel && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {canReviewCancellation(reviewingCancel)
                  ? isCeo
                    ? 'Final CEO Cancellation Approval'
                    : 'HR Cancellation Review (Step 1)'
                  : 'Leave Cancellation Request'}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {staffById.get(reviewingCancel.staffId)?.fullName || reviewingCancel.staffId} ·{' '}
                {reviewingCancel.leaveDuration === 'HOURLY' ? 'HOURLY' : reviewingCancel.leaveType} ·{' '}
                {formatKolkataDate(reviewingCancel.cancelStartDate)} →{' '}
                {formatKolkataDate(reviewingCancel.cancelEndDate)}
              </p>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-500">Cancelling</span>
                <span className="font-semibold tabular-nums">
                  {reviewingCancel.leaveDuration === 'HOURLY'
                    ? `${reviewingCancel.cancelHours ?? reviewingCancel.leaveHours ?? 0} hr`
                    : `${reviewingCancel.cancelDays} day(s)`}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-500">Reason</span>
                <span className="text-right">{reviewingCancel.reason}</span>
              </div>
              {reviewingCancel.hrReviewedBy && (
                <div className="pt-2 mt-1 border-t border-slate-200 dark:border-slate-700 text-[11px] text-sky-700 dark:text-sky-300">
                  HR approved by {reviewingCancel.hrReviewedBy}
                  {reviewingCancel.hrReviewNote ? ` — "${reviewingCancel.hrReviewNote}"` : ''}
                </div>
              )}
            </div>

            {cancelReviewError && (
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                {cancelReviewError}
              </div>
            )}

            {isSelfLeave(reviewingCancel.staffId) ? (
              <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-300">
                You cannot review your own leave cancellation. Another HR member or the Super Admin must decide it.
              </div>
            ) : (
              <div className="space-y-2 text-xs">
                {!canReviewCancellation(reviewingCancel) &&
                  (reviewingCancel.status === 'PENDING' || reviewingCancel.status === 'HR_APPROVED') && (
                    <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-[11px] text-amber-800 dark:text-amber-300">
                      {reviewingCancel.status === 'PENDING'
                        ? 'Waiting for HR approval (Step 1) before CEO final approval.'
                        : 'Approved by HR. Waiting for CEO final approval (Step 2).'}
                    </div>
                  )}
                <label className="block font-medium text-slate-700 dark:text-slate-300">
                  Review Note {canReviewCancellation(reviewingCancel) ? '' : '(read-only)'}
                </label>
                <textarea
                  rows={2}
                  value={cancelReviewNote}
                  disabled={!canReviewCancellation(reviewingCancel)}
                  onChange={(e) => setCancelReviewNote(e.target.value)}
                  placeholder="Reason required when not approving"
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 disabled:opacity-75"
                />
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button
                onClick={() => setReviewingCancel(null)}
                className="px-3.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Close
              </button>
              {canReviewCancellation(reviewingCancel) && (
                <>
                  <button
                    onClick={() => handleCancelDecision('REJECT')}
                    disabled={cancelReviewSaving}
                    className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-red-600 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 disabled:opacity-50"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Not Approve</span>
                  </button>
                  <button
                    onClick={() => handleCancelDecision('APPROVE')}
                    disabled={cancelReviewSaving}
                    className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <CheckCircle className="w-3.5 h-3.5" />
                    <span>
                      {cancelReviewSaving
                        ? 'Saving...'
                        : isCeo
                        ? 'Final Approve (CEO)'
                        : 'Approve (HR Step 1)'}
                    </span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {reviewing && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {canActorReview
                  ? isCeo
                    ? 'Final CEO Leave Approval'
                    : 'HR Leave Review (Step 1)'
                  : 'Leave Request'}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {staffById.get(reviewing.staffId)?.fullName || reviewing.staffId} · {reviewing.leaveType} ·{' '}
                {formatKolkataDate(reviewing.startDate)} → {formatKolkataDate(reviewing.endDate)}
              </p>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-500">
                  {reviewing.leaveDuration === 'HOURLY' ? 'Duration' : 'Days'}
                </span>
                <span className="font-semibold tabular-nums">
                  {reviewing.leaveDuration === 'HOURLY'
                    ? `Hourly (${reviewing.leaveHours ?? 0} hr)`
                    : reviewing.days}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Reason</span>
                <span className="text-right">{reviewing.reason}</span>
              </div>
              {reviewBalance && (
                <>
                  <div className="pt-2 mt-1 border-t border-slate-200 dark:border-slate-700 flex justify-between">
                    <span className="text-slate-500">CL used / allowed</span>
                    <span className="font-mono">
                      {reviewBalance.clDays} / {reviewBalance.clAllowed}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">EL used / allowed</span>
                    <span className="font-mono">
                      {reviewBalance.elDays} / {reviewBalance.elAllowed}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">LWP days</span>
                    <span className="font-mono">{reviewBalance.lwpDays}</span>
                  </div>
                  {reviewing.leaveType === 'CL' && reviewBalance.clDays > reviewBalance.clAllowed && (
                    <div className="mt-2 p-2 rounded bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-[11px] text-rose-700 dark:text-rose-300">
                      CL ({reviewBalance.clDays}) exceeds monthly allowance ({reviewBalance.clAllowed}). Approval is blocked.
                    </div>
                  )}
                  {reviewing.leaveType === 'EL' && reviewBalance.elDays > reviewBalance.elAllowed && (
                    <div className="mt-2 p-2 rounded bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-[11px] text-rose-700 dark:text-rose-300">
                      EL ({reviewBalance.elDays}) exceeds monthly allowance ({reviewBalance.elAllowed}). Approval is blocked.
                    </div>
                  )}
                </>
              )}
            </div>

            {reviewError && (
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                {reviewError}
              </div>
            )}

            {reviewIsSelf ? (
              <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-300">
                You cannot review your own leave request. Another HR member or the Super Admin must decide it.
              </div>
            ) : (
              <div className="space-y-2 text-xs">
                {reviewing.hrReviewedBy && (
                  <div className="p-2.5 rounded-lg bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-900 text-[11px] text-sky-800 dark:text-sky-300">
                    HR approved by {reviewing.hrReviewedBy}
                    {reviewing.hrReviewNote ? ` — "${reviewing.hrReviewNote}"` : ''}
                  </div>
                )}
                {!canActorReview && (reviewing.status === 'PENDING' || reviewing.status === 'HR_APPROVED') && (
                  <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-[11px] text-amber-800 dark:text-amber-300">
                    {reviewing.status === 'PENDING'
                      ? 'Waiting for HR approval (Step 1) before CEO final approval.'
                      : 'Approved by HR. Waiting for CEO final approval (Step 2).'}
                  </div>
                )}
                <label className="block font-medium text-slate-700 dark:text-slate-300">
                  Review Note {canActorReview ? '' : '(read-only)'}
                </label>
                <textarea
                  rows={2}
                  value={reviewNote}
                  disabled={!canActorReview}
                  onChange={(e) => setReviewNote(e.target.value)}
                  placeholder="Reason required when not approving"
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 disabled:opacity-75"
                />
                {reviewing.reviewNote && !canActorReview && (
                  <div className="text-[11px] text-slate-500">Recorded note: {reviewing.reviewNote}</div>
                )}
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button
                onClick={() => setReviewing(null)}
                className="px-3.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Close
              </button>
              {canActorReview && (
                <>
                  <button
                    onClick={() => handleDecision('REJECT')}
                    disabled={reviewingSaving}
                    className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-red-600 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 disabled:opacity-50"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Not Approve</span>
                  </button>
                  <button
                    onClick={() => handleDecision('APPROVE')}
                    disabled={reviewingSaving}
                    className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <CheckCircle className="w-3.5 h-3.5" />
                    <span>
                      {reviewingSaving
                        ? 'Saving...'
                        : isCeo
                        ? 'Final Approve (CEO)'
                        : 'Approve (HR Step 1)'}
                    </span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
