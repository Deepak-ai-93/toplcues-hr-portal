/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { CalendarDays, CheckCircle2, Info, X } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { applyLeave } from '../../lib/api';
import {
  countHourlyLeavesInMonth,
  formatLeaveError,
  LeaveCutoffConfig,
  MAX_HOURLY_LEAVE_HOURS,
  MAX_HOURLY_LEAVES_PER_MONTH,
  MIN_HOURLY_LEAVE_HOURS,
  monthOf,
  planLeaveSegments,
  summarizeLeaveBalance,
  validateLeaveDraft,
} from '../../lib/leaveRules';
import type { LeaveCalendarEntry, LeaveDuration, LeaveRequest, PayrollRuleConfig } from '../../types';

interface StaffApplyLeaveModalProps {
  initialDate: string;
  rules: PayrollRuleConfig;
  requests: LeaveRequest[];
  cutoffConfig: LeaveCutoffConfig;
  existingOnDate?: LeaveCalendarEntry[];
  onClose: () => void;
  onSubmitted: (startDate: string) => void;
}

export const StaffApplyLeaveModal: React.FC<StaffApplyLeaveModalProps> = ({
  initialDate,
  rules,
  requests,
  cutoffConfig,
  existingOnDate = [],
  onClose,
  onSubmitted,
}) => {
  const [startDate, setStartDate] = useState(initialDate);
  const [endDate, setEndDate] = useState(initialDate);
  const [leaveDuration, setLeaveDuration] = useState<LeaveDuration>('FULL_DAY');
  const [leaveHours, setLeaveHours] = useState<string>('1');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const effectiveEndDate = leaveDuration === 'FULL_DAY' ? endDate : startDate;
  const parsedLeaveHours = Number(leaveHours) || 0;
  const monthBalance = useMemo(
    () => summarizeLeaveBalance(requests, rules, monthOf(startDate)),
    [requests, rules, startDate]
  );
  const hourlyUsedCount = useMemo(
    () => countHourlyLeavesInMonth(requests, monthOf(startDate)),
    [requests, startDate]
  );
  const hourlyLimitReached =
    leaveDuration === 'HOURLY' && hourlyUsedCount >= MAX_HOURLY_LEAVES_PER_MONTH;
  const leavePlan = useMemo(
    () =>
      planLeaveSegments(
        startDate,
        effectiveEndDate,
        rules,
        requests,
        cutoffConfig,
        leaveDuration,
        parsedLeaveHours
      ),
    [startDate, effectiveEndDate, rules, requests, cutoffConfig, leaveDuration, parsedLeaveHours]
  );
  const classification = leavePlan.primaryClassification;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const validationErrors: string[] = [];
    const rollingRequests: LeaveRequest[] = [...requests];
    leavePlan.segments.forEach((seg, idx) => {
      const segErrors = validateLeaveDraft(
        {
          leaveType: seg.leaveType,
          leaveDuration: seg.leaveDuration,
          leaveHours: seg.leaveDuration === 'HOURLY' ? seg.leaveHours : undefined,
          startDate: seg.startDate,
          endDate: seg.endDate,
          reason,
        },
        rules,
        rollingRequests,
        cutoffConfig
      );
      validationErrors.push(...segErrors);
      rollingRequests.push({
        id: `draft-seg-${idx}`,
        staffId: '',
        leaveType: seg.leaveType,
        leaveDuration: seg.leaveDuration,
        leaveHours: seg.leaveHours,
        startDate: seg.startDate,
        endDate: seg.endDate,
        days: seg.effectiveDays,
        leaveMonth: monthOf(seg.startDate),
        reason: reason.trim(),
        status: 'PENDING',
        appliedByEmail: '',
        appliedOnBehalf: false,
        createdAt: '',
        updatedAt: '',
      });
    });
    if (validationErrors.length > 0) {
      setErrors(Array.from(new Set(validationErrors)));
      return;
    }

    setSaving(true);
    setErrors([]);
    const submittedLabels: string[] = [];
    try {
      for (let idx = 0; idx < leavePlan.segments.length; idx++) {
        const seg = leavePlan.segments[idx];
        const segReason = leavePlan.isSplit
          ? `${reason.trim()} [Auto-split ${idx + 1}/${leavePlan.segments.length}: ${seg.leaveType}]`
          : reason.trim();
        await applyLeave({
          leaveType: seg.leaveType,
          leaveDuration: seg.leaveDuration,
          leaveHours: seg.leaveDuration === 'HOURLY' ? seg.leaveHours : undefined,
          startDate: seg.startDate,
          endDate: seg.endDate,
          reason: segReason,
        });
        submittedLabels.push(`${seg.leaveType} (${seg.startDate}${seg.endDate !== seg.startDate ? ` to ${seg.endDate}` : ''})`);
      }
      onSubmitted(startDate);
    } catch (err) {
      const baseMsg = err instanceof Error ? err.message : 'Failed to submit leave request.';
      if (submittedLabels.length > 0) {
        setErrors([
          `Submitted ${submittedLabels.join(', ')}, but the remaining part failed: ${baseMsg}`,
        ]);
      } else {
        setErrors([baseMsg]);
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto shadow-xl">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-indigo-600" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Apply for Leave
            </h3>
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
          {existingOnDate.length > 0 && (
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1">
              <div className="font-semibold text-slate-700 dark:text-slate-300">
                Existing leave on {initialDate}:
              </div>
              {existingOnDate.map((entry) => (
                <div key={entry.id} className="text-slate-600 dark:text-slate-400">
                  {entry.leaveType} ({entry.startDate} to {entry.endDate}) — {entry.status}
                </div>
              ))}
            </div>
          )}

          {errors.length > 0 && (
            <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200 space-y-2.5">
              {errors.map((err, idx) => {
                const friendly = formatLeaveError(err);
                return (
                  <div key={idx} className="space-y-1">
                    <div className="font-semibold text-rose-900 dark:text-rose-100">
                      {friendly.title}
                    </div>
                    <p className="text-[11px] text-rose-700 dark:text-rose-300">
                      <span className="font-semibold">Why:</span> {friendly.why}
                    </p>
                    <ol className="list-decimal list-inside text-[11px] text-rose-700 dark:text-rose-300 space-y-0.5 pl-0.5">
                      {friendly.steps.map((step, sIdx) => (
                        <li key={sIdx}>{step}</li>
                      ))}
                    </ol>
                  </div>
                );
              })}
            </div>
          )}

          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
              Leave Duration *
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(
                [
                  { id: 'FULL_DAY', label: 'Full Day' },
                  { id: 'FIRST_HALF', label: 'First Half' },
                  { id: 'SECOND_HALF', label: 'Second Half' },
                  { id: 'HOURLY', label: 'Hourly' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLeaveDuration(opt.id)}
                  className={`py-1.5 px-2 rounded-lg border font-medium transition-colors ${
                    leaveDuration === opt.id
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {leaveDuration === 'HOURLY' && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="block font-medium text-slate-700 dark:text-slate-300">
                  Leave Hours (Min 30 min / 0.5 hr – Max {MAX_HOURLY_LEAVE_HOURS} hrs) *
                </label>
                <span className="text-[11px] font-medium text-slate-500">
                  {hourlyUsedCount}/{MAX_HOURLY_LEAVES_PER_MONTH} used
                </span>
              </div>
              <input
                type="number"
                min={MIN_HOURLY_LEAVE_HOURS}
                max={MAX_HOURLY_LEAVE_HOURS}
                step="0.5"
                required
                disabled={hourlyLimitReached}
                value={leaveHours}
                onChange={(e) => setLeaveHours(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 disabled:opacity-60"
              />
              {hourlyLimitReached && (
                <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                  You have already used all {MAX_HOURLY_LEAVES_PER_MONTH} hourly leaves for {monthOf(startDate)}.
                </p>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Start Date *
              </label>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => {
                  const val = e.target.value;
                  setStartDate(val);
                  if (endDate < val || leaveDuration !== 'FULL_DAY') setEndDate(val);
                }}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                End Date *
              </label>
              <input
                type="date"
                required
                min={startDate}
                disabled={leaveDuration !== 'FULL_DAY'}
                value={effectiveEndDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 disabled:opacity-60"
              />
            </div>
          </div>

          <div className="p-2.5 rounded-lg bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900 flex items-start gap-2">
            <Info className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0">
              {leavePlan.isSplit ? (
                <>
                  <div className="font-semibold text-indigo-900 dark:text-indigo-200">
                    Auto-Split Leave ({leavePlan.totalDays} days → {leavePlan.segments.length} requests)
                  </div>
                  <p className="text-[11px] text-indigo-700 dark:text-indigo-300 mt-0.5">
                    {leavePlan.explanation}
                  </p>
                  <ul className="mt-1.5 space-y-1 text-[11px]">
                    {leavePlan.segments.map((seg, idx) => (
                      <li
                        key={`${seg.leaveType}-${seg.startDate}`}
                        className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-white/80 dark:bg-slate-900/60 border border-indigo-200/70 dark:border-indigo-800/70"
                      >
                        <span className="font-semibold text-slate-800 dark:text-slate-100">
                          {idx + 1}. {seg.leaveType} ({seg.effectiveDays}d)
                        </span>
                        <span className="font-mono text-slate-600 dark:text-slate-300">
                          {seg.startDate}
                          {seg.endDate !== seg.startDate ? ` → ${seg.endDate}` : ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <>
                  <div className="font-semibold text-indigo-900 dark:text-indigo-200">
                    {classification.label} •{' '}
                    {classification.leaveDuration === 'HOURLY'
                      ? `${classification.leaveHours ?? parsedLeaveHours} hr(s)`
                      : `${classification.effectiveDays} day(s)`}
                  </div>
                  <p className="text-[11px] text-indigo-700 dark:text-indigo-300 mt-0.5">
                    {classification.explanation}
                  </p>
                </>
              )}
              <p className="text-[11px] text-indigo-600/90 dark:text-indigo-400 mt-1">
                {monthOf(startDate)} balance: {monthBalance.clRemaining} of {monthBalance.clAllowed} CL/EL slot remaining ({monthBalance.clDays} CL, {monthBalance.elDays} EL used).
              </p>
            </div>
          </div>

          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
              Reason / Message *
            </label>
            <textarea
              rows={2}
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Enter reason for leave..."
              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg font-medium text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !reason.trim() || hourlyLimitReached}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-semibold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {saving
                ? 'Submitting...'
                : leavePlan.isSplit
                ? `Submit Leave (${leavePlan.segments.length} parts)`
                : 'Submit Leave'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
