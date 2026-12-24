/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { AlertTriangle, CalendarDays, CalendarX2, CheckCircle, Clock, Plus, Undo2, XCircle } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { CancelLeaveModal } from '../../components/leave/CancelLeaveModal';
import { StaffApplyLeaveModal } from '../../components/leave/StaffApplyLeaveModal';
import { CompanySettings, LeaveCancellation, LeaveRequest, PayrollRuleConfig } from '../../types';
import {
  cancelLeave,
  getCompanySettings,
  getPayrollRules,
  listLeaveCancellations,
  listLeaveRequests,
  withdrawLeaveCancellation,
} from '../../lib/api';
import { useAuth } from '../../lib/authContext';
import { subscribeToLeaveCancellations, subscribeToLeaveRequests } from '../../lib/notificationService';
import { DEFAULT_PAYROLL_RULES, formatKolkataDate } from '../../lib/payrollCalculator';
import {
  DEFAULT_COMPANY_TIMEZONE,
  DEFAULT_NEXT_DAY_CUTOFF_TIME,
  getLocalDateAndTime,
  monthOf,
  summarizeLeaveBalance,
} from '../../lib/leaveRules';

const localToday = (tz = DEFAULT_COMPANY_TIMEZONE) => getLocalDateAndTime(new Date(), tz).date;
const currentMonth = () => localToday().slice(0, 7);

const statusStyles: Record<string, string> = {
  PENDING: 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
  HR_APPROVED: 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300',
  APPROVED: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
  REJECTED: 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300',
  CANCELLED: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400',
};

const cancelStatusStyles: Record<string, string> = {
  PENDING: 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
  HR_APPROVED: 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300',
  APPROVED: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
  REJECTED: 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300',
  WITHDRAWN: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400',
};

const cancelStatusLabels: Record<string, string> = {
  PENDING: 'Cancel: Pending HR',
  HR_APPROVED: 'Cancel: HR Approved (Pending CEO)',
  APPROVED: 'Cancel: Approved',
  REJECTED: 'Cancel: Rejected',
  WITHDRAWN: 'Cancel: Withdrawn',
};

const statusLabels: Record<string, string> = {
  PENDING: 'Pending HR',
  HR_APPROVED: 'HR Approved (Awaiting CEO)',
  APPROVED: 'Final Approved',
  REJECTED: 'Rejected',
  CANCELLED: 'Cancelled',
};

export const StaffLeavePage: React.FC = () => {
  const { staffProfile } = useAuth();
  const [requests, setRequests] = useState<LeaveRequest[]>([]);
  const [cancellations, setCancellations] = useState<LeaveCancellation[]>([]);
  const [rules, setRules] = useState<PayrollRuleConfig>(DEFAULT_PAYROLL_RULES);
  const [companySettings, setCompanySettings] = useState<CompanySettings | null>(null);
  const [month, setMonth] = useState<string>(currentMonth());
  const [loading, setLoading] = useState<boolean>(true);
  const [isApplyOpen, setIsApplyOpen] = useState<boolean>(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<LeaveRequest | null>(null);
  const [withdrawingId, setWithdrawingId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!staffProfile) return;
    loadLeave();
    const unsubscribe = subscribeToLeaveRequests(() => {
      void loadLeave();
    }, staffProfile.id);
    const unsubscribeCancellations = subscribeToLeaveCancellations(() => {
      void loadLeave();
    }, staffProfile.id);
    return () => {
      unsubscribe();
      unsubscribeCancellations();
    };
  }, [staffProfile]);

  async function loadLeave() {
    if (!staffProfile) return;
    setLoading(true);
    try {
      const [loadedRequests, loadedRules, loadedSettings, loadedCancellations] = await Promise.all([
        listLeaveRequests(staffProfile.id),
        getPayrollRules(DEFAULT_PAYROLL_RULES.id),
        getCompanySettings(),
        listLeaveCancellations(staffProfile.id),
      ]);
      setRequests(loadedRequests);
      setCancellations(loadedCancellations);
      if (loadedRules) setRules(loadedRules);
      if (loadedSettings) setCompanySettings(loadedSettings);
      setCancelTarget((prev) => (prev ? loadedRequests.find((r) => r.id === prev.id) ?? null : null));
    } catch (err) {
      console.warn('Error loading leave:', err);
    } finally {
      setLoading(false);
    }
  }

  function cancellationsFor(requestId: string): LeaveCancellation[] {
    return cancellations
      .filter((row) => row.leaveRequestId === requestId)
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }

  async function handleWithdrawCancellation(row: LeaveCancellation) {
    if (!window.confirm('Withdraw this leave cancellation request?')) return;
    setWithdrawingId(row.id);
    setBanner(null);
    try {
      await withdrawLeaveCancellation(row.id);
      setBanner({ type: 'success', text: 'Cancellation request withdrawn.' });
      await loadLeave();
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to withdraw cancellation request.',
      });
    } finally {
      setWithdrawingId(null);
    }
  }

  const balance = useMemo(
    () => summarizeLeaveBalance(requests, rules, month),
    [requests, rules, month]
  );
  const monthOptions = useMemo(() => {
    const values = new Set<string>([currentMonth(), month]);
    requests.forEach((request) => values.add(request.leaveMonth));
    return Array.from(values).sort().reverse();
  }, [requests, month]);

  const companyTz = companySettings?.companyTimezone || DEFAULT_COMPANY_TIMEZONE;
  const cutoffConfig = useMemo(
    () => ({
      timeZone: companyTz,
      cutoffTime: companySettings?.nextDayLeaveCutoffTime || DEFAULT_NEXT_DAY_CUTOFF_TIME,
      enabled: companySettings?.nextDayElOnlyEnabled ?? true,
    }),
    [companyTz, companySettings?.nextDayLeaveCutoffTime, companySettings?.nextDayElOnlyEnabled]
  );

  function openApply() {
    setIsApplyOpen(true);
  }

  async function handleCancel(request: LeaveRequest) {
    if (!window.confirm('Cancel this pending leave request?')) return;
    setCancellingId(request.id);
    try {
      await cancelLeave(request.id);
      await loadLeave();
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Failed to cancel leave request.');
    } finally {
      setCancellingId(null);
    }
  }

  if (!staffProfile) {
    return (
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-8 text-center text-sm text-slate-500">
        No active staff profile is linked to this account.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Apply for Leave
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Apply for CL, EL, or LWP. Pending and approved days count toward your monthly allowance.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="text-xs px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300"
          >
            {monthOptions.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
          <button
            onClick={openApply}
            className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 rounded-lg hover:bg-slate-800"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Apply Leave</span>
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

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <CalendarDays className="w-3.5 h-3.5 text-indigo-500" /> CL remaining
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums">{balance.clRemaining}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {balance.clDays} CL + {balance.elWithinCl} EL used of {balance.clAllowed}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <CheckCircle className="w-3.5 h-3.5 text-emerald-500" /> EL remaining
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums">{balance.elRemaining}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {balance.elDays} EL used of {balance.elAllowed}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-amber-500" /> LWP used
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums">{balance.lwpDays}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">Unpaid leave, no monthly cap</div>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs whitespace-nowrap">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-3 px-4 font-semibold">Type</th>
                <th className="py-3 px-4 font-semibold">Dates</th>
                <th className="py-3 px-4 font-semibold text-right">Days</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold">Reviewer Note</th>
                <th className="py-3 px-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {!loading && requests.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">
                    No leave requests yet. Use Apply Leave to submit one.
                  </td>
                </tr>
              ) : (
                requests.map((request) => (
                  <tr key={request.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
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
                    <td className="py-3 px-4">
                      <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-medium ${statusStyles[request.status] || statusStyles.PENDING}`}>
                        {statusLabels[request.status] || request.status}
                      </span>
                      {(() => {
                        const rows = cancellationsFor(request.id);
                        const latest = rows[0];
                        if (!latest) return null;
                        return (
                          <div className="mt-1">
                            <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-medium ${cancelStatusStyles[latest.status] || cancelStatusStyles.PENDING}`}>
                              {cancelStatusLabels[latest.status] || latest.status}
                            </span>
                          </div>
                        );
                      })()}
                    </td>
                    <td className="py-3 px-4 text-[11px] text-slate-500 max-w-[220px] whitespace-normal">
                      {request.reviewNote || '—'}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex flex-col items-end gap-1">
                        {request.status === 'PENDING' && (
                          <button
                            onClick={() => handleCancel(request)}
                            disabled={cancellingId === request.id}
                            className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded transition-colors disabled:opacity-50 ml-auto"
                          >
                            <XCircle className="w-3 h-3" />
                            <span>Cancel</span>
                          </button>
                        )}
                        {(() => {
                          const rows = cancellationsFor(request.id);
                          const open = rows.find((r) => r.status === 'PENDING' || r.status === 'HR_APPROVED');
                          const hourlyAlreadyCancelled =
                            request.leaveDuration === 'HOURLY' &&
                            rows.some((r) => r.status === 'APPROVED');
                          if (request.status !== 'APPROVED') return null;
                          return (
                            <>
                              {!open && !hourlyAlreadyCancelled && (
                                <button
                                  onClick={() => setCancelTarget(request)}
                                  className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded transition-colors ml-auto"
                                >
                                  <CalendarX2 className="w-3 h-3" />
                                  <span>Cancel Leave</span>
                                </button>
                              )}
                              {open && (
                                <button
                                  onClick={() => handleWithdrawCancellation(open)}
                                  disabled={withdrawingId === open.id}
                                  className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 rounded transition-colors disabled:opacity-50 ml-auto"
                                >
                                  <Undo2 className="w-3 h-3" />
                                  <span>{withdrawingId === open.id ? 'Withdrawing...' : 'Withdraw'}</span>
                                </button>
                              )}
                            </>
                          );
                        })()}
                        {request.status !== 'PENDING' && request.status !== 'APPROVED' && (
                          <span className="text-[11px] text-slate-400">—</span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {cancelTarget && (
        <CancelLeaveModal
          request={cancelTarget}
          onClose={() => setCancelTarget(null)}
          onSubmitted={(message) => {
            setCancelTarget(null);
            setBanner({ type: 'success', text: message });
            void loadLeave();
          }}
        />
      )}

      {isApplyOpen && (
        <StaffApplyLeaveModal
          initialDate={localToday(companyTz)}
          rules={rules}
          requests={requests}
          cutoffConfig={cutoffConfig}
          onClose={() => setIsApplyOpen(false)}
          onSubmitted={(startDate) => {
            setIsApplyOpen(false);
            setMonth(monthOf(startDate));
            void loadLeave();
          }}
        />
      )}
    </div>
  );
};
