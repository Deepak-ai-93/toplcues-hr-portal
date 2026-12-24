/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { CalendarX2, Info, X } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { applyLeaveCancellation } from '../../lib/api';
import { countInclusiveDays, getLocalDateAndTime } from '../../lib/leaveRules';
import { formatKolkataDate } from '../../lib/payrollCalculator';
import type { LeaveRequest } from '../../types';

interface CancelLeaveModalProps {
  request: LeaveRequest;
  onClose: () => void;
  onSubmitted: (message: string) => void;
}

export const CancelLeaveModal: React.FC<CancelLeaveModalProps> = ({
  request,
  onClose,
  onSubmitted,
}) => {
  const isHalfOrHourly =
    !!request.leaveDuration && request.leaveDuration !== 'FULL_DAY';
  const today = getLocalDateAndTime(new Date()).date;
  const minDate = request.startDate > today ? request.startDate : today;
  const maxDate = request.endDate;

  const [cancelStart, setCancelStart] = useState<string>(request.endDate);
  const [cancelEnd, setCancelEnd] = useState<string>(request.endDate);
  const [reason, setReason] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<boolean>(false);

  const isHourly = request.leaveDuration === 'HOURLY';
  const cancelDays = useMemo(() => {
    if (isHourly) return 0;
    if (isHalfOrHourly) return request.days;
    return countInclusiveDays(cancelStart, cancelEnd);
  }, [cancelStart, cancelEnd, isHalfOrHourly, isHourly, request.days]);

  const remainingDays = useMemo(() => {
    if (isHourly || isHalfOrHourly) return 0;
    return Math.max(0, request.days - cancelDays);
  }, [cancelDays, isHalfOrHourly, isHourly, request.days]);

  const remainingRanges = useMemo(() => {
    if (isHourly || isHalfOrHourly || cancelDays <= 0) return [];
    const ranges: string[] = [];
    if (cancelStart > request.startDate) {
      const prev = new Date(`${cancelStart}T00:00:00Z`);
      prev.setUTCDate(prev.getUTCDate() - 1);
      ranges.push(`${request.startDate} → ${prev.toISOString().slice(0, 10)}`);
    }
    if (cancelEnd < request.endDate) {
      const next = new Date(`${cancelEnd}T00:00:00Z`);
      next.setUTCDate(next.getUTCDate() + 1);
      ranges.push(`${next.toISOString().slice(0, 10)} → ${request.endDate}`);
    }
    return ranges;
  }, [request.startDate, request.endDate, cancelStart, cancelEnd, cancelDays, isHalfOrHourly, isHourly]);

  function applyPreset(kind: 'full' | 'first' | 'last') {
    if (isHalfOrHourly) {
      setCancelStart(request.startDate);
      setCancelEnd(request.startDate);
      return;
    }
    if (kind === 'full') {
      setCancelStart(request.startDate);
      setCancelEnd(request.endDate);
    } else if (kind === 'first') {
      setCancelStart(request.startDate);
      setCancelEnd(request.startDate);
    } else {
      setCancelStart(request.endDate);
      setCancelEnd(request.endDate);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!reason.trim()) {
      setError('A cancellation reason is required.');
      return;
    }
    if (cancelEnd < cancelStart) {
      setError('Cancel End Date must be on or after Cancel Start Date.');
      return;
    }
    setSaving(true);
    try {
      await applyLeaveCancellation({
        leaveRequestId: request.id,
        cancelStartDate: cancelStart,
        cancelEndDate: cancelEnd,
        reason: reason.trim(),
      });
      const label = isHourly
        ? `${request.leaveHours ?? 0} hr(s) on ${formatKolkataDate(request.startDate)}`
        : `${cancelDays} day(s) (${formatKolkataDate(cancelStart)} → ${formatKolkataDate(cancelEnd)})`;
      onSubmitted(`Cancellation request submitted for ${label}. Sent to HR for approval, then CEO final approval.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit cancellation request.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl max-h-[90vh] overflow-y-auto">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CalendarX2 className="w-4 h-4 text-rose-600" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Cancel Approved Leave</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-3 text-xs">
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-[11px]">
            <div className="font-semibold text-slate-800 dark:text-slate-200">
              {isHourly ? 'HOURLY' : request.leaveType} · {formatKolkataDate(request.startDate)} →{' '}
              {formatKolkataDate(request.endDate)}
            </div>
            <div className="text-slate-500 dark:text-slate-400 mt-0.5">
              {isHourly
                ? `${request.leaveHours ?? 0} hr(s), early leave deduction ₹50/hr`
                : `${request.days} day(s) · ${request.reason}`}
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-[11px] text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          {!isHalfOrHourly && (
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => applyPreset('full')}
                className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-medium hover:bg-slate-100 dark:hover:bg-slate-700"
              >
                Full Leave
              </button>
              <button
                type="button"
                onClick={() => applyPreset('first')}
                className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-medium hover:bg-slate-100 dark:hover:bg-slate-700"
              >
                First Day
              </button>
              <button
                type="button"
                onClick={() => applyPreset('last')}
                className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-medium hover:bg-slate-100 dark:hover:bg-slate-700"
              >
                Last Day
              </button>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Cancel Start Date *
              </label>
              <input
                type="date"
                required
                min={minDate}
                max={maxDate}
                disabled={isHalfOrHourly}
                value={cancelStart}
                onChange={(e) => {
                  const val = e.target.value;
                  setCancelStart(val);
                  if (cancelEnd < val) setCancelEnd(val);
                }}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 disabled:opacity-60"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Cancel End Date *
              </label>
              <input
                type="date"
                required
                min={cancelStart}
                max={maxDate}
                disabled={isHalfOrHourly}
                value={cancelEnd}
                onChange={(e) => setCancelEnd(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 disabled:opacity-60"
              />
            </div>
          </div>

          <div className="p-2.5 rounded-lg bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 flex items-start gap-2 text-[11px] text-rose-800 dark:text-rose-200">
            <Info className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <div className="font-semibold">
                {isHourly
                  ? `Cancelling ${request.leaveHours ?? 0} hr(s) — early leave deduction reversed on final approval.`
                  : `Cancelling ${cancelDays} day(s): ${formatKolkataDate(cancelStart)} → ${formatKolkataDate(cancelEnd)}`}
              </div>
              {!isHalfOrHourly && (
                <div>
                  Remaining leave: {remainingDays} day(s)
                  {remainingRanges.length > 0
                    ? ` (${remainingRanges.map((r) => `${formatKolkataDate(r.split(' → ')[0])} → ${formatKolkataDate(r.split(' → ')[1])}`).join(' and ')})`
                    : ' — whole leave will be cancelled'}
                </div>
              )}
              <div>
                On final CEO approval, your {request.leaveType} balance is restored
                {request.leaveType === 'EL' || request.leaveType === 'LWP' ? ' and deducted points are refunded' : ''}.
              </div>
            </div>
          </div>

          <div className="p-2.5 rounded-lg bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900 text-[11px] text-indigo-800 dark:text-indigo-200">
            Approval flow: Staff submits → HR approves → CEO final approves. You can withdraw while it is pending.
          </div>

          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
              Cancellation Reason *
            </label>
            <textarea
              rows={2}
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Why are you cancelling this leave?"
              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg font-medium text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !reason.trim()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-semibold bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-50"
            >
              <CalendarX2 className="w-3.5 h-3.5" />
              {saving ? 'Submitting...' : 'Submit Cancellation'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
