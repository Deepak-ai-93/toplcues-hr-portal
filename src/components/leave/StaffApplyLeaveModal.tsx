/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { CalendarDays, CheckCircle2, Info, X } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { applyLeave } from '../../lib/api';
import {
  countInclusiveDays,
  determineAutoLeaveType,
  LeaveCutoffConfig,
  validateLeaveDraft,
} from '../../lib/leaveRules';
import type { LeaveCalendarEntry, LeaveRequest, PayrollRuleConfig } from '../../types';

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
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const days = countInclusiveDays(startDate, endDate);
  const classification = useMemo(
    () => determineAutoLeaveType(startDate, endDate, rules, requests, cutoffConfig),
    [startDate, endDate, rules, requests, cutoffConfig]
  );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const validationErrors = validateLeaveDraft(
      {
        leaveType: classification.leaveType,
        startDate,
        endDate,
        reason,
      },
      rules,
      requests,
      cutoffConfig
    );
    if (validationErrors.length > 0) {
      setErrors(validationErrors);
      return;
    }

    setSaving(true);
    setErrors([]);
    try {
      await applyLeave({
        leaveType: classification.leaveType,
        startDate,
        endDate,
        reason: reason.trim(),
      });
      onSubmitted(startDate);
    } catch (err) {
      setErrors([err instanceof Error ? err.message : 'Failed to submit leave request.']);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 w-full max-w-md shadow-xl overflow-hidden">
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
            <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 space-y-1">
              {errors.map((err, idx) => (
                <div key={idx}>{err}</div>
              ))}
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
                  if (endDate < val) setEndDate(val);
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
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="p-2.5 rounded-lg bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900 flex items-start gap-2">
            <Info className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-indigo-900 dark:text-indigo-200">
                {classification.label} {days > 0 ? `• ${days} day(s)` : ''}
              </div>
              <p className="text-[11px] text-indigo-700 dark:text-indigo-300 mt-0.5">
                {classification.explanation}
              </p>
            </div>
          </div>

          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
              Reason / Message *
            </label>
            <textarea
              rows={3}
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
              disabled={saving || !reason.trim()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-semibold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {saving ? 'Submitting...' : 'Submit Leave'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
