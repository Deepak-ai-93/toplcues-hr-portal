/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { BellRing, CheckCircle, Clock, RefreshCw, Search, Send, Users, XCircle } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { LeaveHandover, LeaveRequest, PayrollRuleConfig, StaffProfile } from '../../types';
import {
  dispatchLeaveHandoverReminders,
  getPayrollRules,
  listLeaveHandovers,
  listLeaveRequests,
  listStaff,
  resendPendingLeaveNotifications,
  reviewLeave,
} from '../../lib/api';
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
};

const statusLabels: Record<string, string> = {
  PENDING: 'Pending HR',
  HR_APPROVED: 'HR Approved (Pending CEO)',
  APPROVED: 'Final Approved',
  REJECTED: 'Rejected',
  CANCELLED: 'Cancelled',
};

export const LeaveRequestsPage: React.FC = () => {
  const { staffProfile, role } = useAuth();
  const isHr = role === 'HR';
  const isCeo = role === 'SUPER_ADMIN';
  const [requests, setRequests] = useState<LeaveRequest[]>([]);
  const [handoversByRequest, setHandoversByRequest] = useState<Map<string, LeaveHandover[]>>(new Map());
  const [staffList, setStaffList] = useState<StaffProfile[]>([]);
  const [rules, setRules] = useState<PayrollRuleConfig>(DEFAULT_PAYROLL_RULES);
  const [loading, setLoading] = useState<boolean>(true);
  const [statusFilter, setStatusFilter] = useState<string>(() => (isCeo ? 'HR_APPROVED' : 'PENDING'));
  const [typeFilter, setTypeFilter] = useState<string>('ALL');
  const [monthFilter, setMonthFilter] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [reviewing, setReviewing] = useState<LeaveRequest | null>(null);
  const [reviewNote, setReviewNote] = useState<string>('');
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [reviewingSaving, setReviewingSaving] = useState<boolean>(false);
  const [quickActionId, setQuickActionId] = useState<string | null>(null);
  const [resending, setResending] = useState<boolean>(false);
  const [sendingReminders, setSendingReminders] = useState<boolean>(false);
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
      const [loadedRequests, loadedStaff, loadedRules, loadedHandovers] = await Promise.all([
        listLeaveRequests(),
        listStaff(),
        getPayrollRules(DEFAULT_PAYROLL_RULES.id),
        listLeaveHandovers().catch(() => [] as LeaveHandover[]),
      ]);
      const grouped = new Map<string, LeaveHandover[]>();
      for (const h of loadedHandovers) {
        const list = grouped.get(h.leaveRequestId) ?? [];
        list.push(h);
        grouped.set(h.leaveRequestId, list);
      }
      setHandoversByRequest(grouped);
      setRequests(loadedRequests);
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

  const staffById = new Map(staffList.map((member) => [member.id, member]));
  const months = Array.from(new Set(requests.map((request) => request.leaveMonth))).sort().reverse();
  const currentMonth = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).slice(0, 7);

  const filtered = requests.filter((request) => {
    const staff = staffById.get(request.staffId);
    const haystack = `${staff?.fullName || ''} ${staff?.employeeCode || ''} ${request.reason}`.toLowerCase();
    const matchesSearch = !searchTerm || haystack.includes(searchTerm.toLowerCase());
    const matchesStatus = statusFilter === 'ALL' || request.status === statusFilter;
    const matchesType = typeFilter === 'ALL' || request.leaveType === typeFilter;
    const matchesMonth = monthFilter === 'ALL' || request.leaveMonth === monthFilter;
    return matchesSearch && matchesStatus && matchesType && matchesMonth;
  });

  const pendingCount = requests.filter((request) => request.status === 'PENDING').length;
  const hrApprovedCount = requests.filter((request) => request.status === 'HR_APPROVED').length;
  const approvedThisMonth = requests.filter(
    (request) => request.status === 'APPROVED' && request.leaveMonth === currentMonth
  ).length;
  const rejectedCount = requests.filter((request) => request.status === 'REJECTED').length;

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
          ? 'Leave request final approved. Notification & email sent to Staff, HR, and CEO.'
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

  async function handleSendHandoverReminders() {
    setSendingReminders(true);
    setBanner(null);
    try {
      const count = await dispatchLeaveHandoverReminders();
      setBanner({
        type: 'success',
        text:
          count > 0
            ? `Dispatched ${count} handover reminder / follow-up notification(s) & email(s).`
            : 'No active or completed leave handovers currently require a reminder.',
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to dispatch handover reminders.',
      });
    } finally {
      setSendingReminders(false);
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
            ? `Re-sent ${count} leave request alert(s) & email(s) to HR and CEO.`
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
            onClick={handleSendHandoverReminders}
            disabled={sendingReminders}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 rounded-lg hover:bg-amber-100 disabled:opacity-50"
          >
            <BellRing className="w-3.5 h-3.5" />
            <span>{sendingReminders ? 'Sending...' : 'Send Handover Reminders'}</span>
          </button>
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

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-amber-500" /> Pending HR
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums">{pendingCount}</div>
        </div>
        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-sky-500" /> HR Approved (Pending CEO)
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums">{hrApprovedCount}</div>
        </div>
        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <CheckCircle className="w-3.5 h-3.5 text-emerald-500" /> Final Approved this month
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums">{approvedThisMonth}</div>
        </div>
        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <XCircle className="w-3.5 h-3.5 text-red-500" /> Rejected
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums">{rejectedCount}</div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
        <div className="relative flex-1 min-w-[200px] sm:min-w-[240px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search by staff, code, or reason..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder-slate-400"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300"
          >
            <option value="ALL">All Statuses</option>
            <option value="PENDING">Pending HR</option>
            <option value="HR_APPROVED">HR Approved (Pending CEO)</option>
            <option value="APPROVED">Final Approved</option>
            <option value="REJECTED">Rejected</option>
            <option value="CANCELLED">Cancelled</option>
          </select>
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300"
          >
            <option value="ALL">All Types</option>
            <option value="CL">CL</option>
            <option value="EL">EL</option>
            <option value="LWP">LWP</option>
          </select>
          <select
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300"
          >
            <option value="ALL">All Months</option>
            {months.map((month) => (
              <option key={month} value={month}>
                {month}
              </option>
            ))}
          </select>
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
                <th className="py-3 px-4 font-semibold">Handover</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-400">
                    Loading leave requests...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-400">
                    No leave requests match the current filters.
                  </td>
                </tr>
              ) : (
                filtered.map((request) => {
                  const staff = staffById.get(request.staffId);
                  const reqHandovers = handoversByRequest.get(request.id) ?? [];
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
                      <td className="py-3 px-4 font-mono font-semibold">{request.leaveType}</td>
                      <td className="py-3 px-4 text-[11px] text-slate-600 dark:text-slate-400">
                        {formatKolkataDate(request.startDate)} → {formatKolkataDate(request.endDate)}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums">{request.days}</td>
                      <td className="py-3 px-4 font-mono text-[11px]">{request.leaveMonth}</td>
                      <td className="py-3 px-4 text-[11px] text-slate-500">
                        {request.appliedOnBehalf ? 'On behalf' : 'Self'} · {request.appliedByEmail}
                      </td>
                      <td className="py-3 px-4 text-[11px] text-slate-600 dark:text-slate-300 max-w-[210px] whitespace-normal">
                        {reqHandovers.length === 0 ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          <div className="space-y-0.5">
                            {reqHandovers.map((h) => {
                              const assignee = staffById.get(h.assigneeStaffId);
                              return (
                                <div key={h.id} className="truncate">
                                  <span className="font-semibold">{assignee?.fullName || h.assigneeStaffId}</span>{' '}
                                  <span className="text-[10px] font-mono text-indigo-600 dark:text-indigo-400">
                                    [{h.status}]
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        )}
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
                <span className="text-slate-500">Days</span>
                <span className="font-semibold tabular-nums">{reviewing.days}</span>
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
                      {reviewBalance.clDays} + {reviewBalance.elWithinCl} EL / {reviewBalance.clAllowed}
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
                </>
              )}
            </div>

            {(() => {
              const modalHandovers = handoversByRequest.get(reviewing.id) ?? [];
              if (modalHandovers.length === 0) return null;
              return (
                <div className="p-3 rounded-lg bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900 text-xs space-y-2">
                  <div className="font-semibold text-indigo-900 dark:text-indigo-200 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5" />
                    <span>Handover Tasks ({modalHandovers.length})</span>
                  </div>
                  <div className="space-y-1.5">
                    {modalHandovers.map((h) => {
                      const assignee = staffById.get(h.assigneeStaffId);
                      return (
                        <div
                          key={h.id}
                          className="p-2 rounded bg-white dark:bg-slate-900 border border-indigo-100 dark:border-indigo-900/60"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {assignee?.fullName || h.assigneeStaffId}{' '}
                              <span className="font-mono text-[10px] text-slate-400">
                                ({assignee?.employeeCode || '—'})
                              </span>
                            </span>
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300">
                              {h.status}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                            {h.taskSummary}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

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
