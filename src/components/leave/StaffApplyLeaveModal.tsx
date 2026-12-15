/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { CalendarDays, CheckCircle2, Info, Plus, Trash2, Users, X } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { applyLeave, listActiveColleagues } from '../../lib/api';
import { useAuth } from '../../lib/authContext';
import {
  countInclusiveDays,
  determineAutoLeaveType,
  LeaveCutoffConfig,
  validateLeaveDraft,
} from '../../lib/leaveRules';
import type { ActiveColleague, LeaveCalendarEntry, LeaveDuration, LeaveHandoverInput, LeaveRequest, PayrollRuleConfig } from '../../types';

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
  const { staffProfile } = useAuth();
  const [startDate, setStartDate] = useState(initialDate);
  const [endDate, setEndDate] = useState(initialDate);
  const [leaveDuration, setLeaveDuration] = useState<LeaveDuration>('FULL_DAY');
  const [reason, setReason] = useState('');
  const [colleagues, setColleagues] = useState<ActiveColleague[]>([]);
  const [colleaguesLoading, setColleaguesLoading] = useState(true);
  const [colleaguesError, setColleaguesError] = useState<string | null>(null);
  const [selectedHandoverStaffId, setSelectedHandoverStaffId] = useState('');
  const [handovers, setHandovers] = useState<LeaveHandoverInput[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    setColleaguesLoading(true);
    setColleaguesError(null);
    listActiveColleagues()
      .then((rows) => {
        if (!active) return;
        setColleagues(rows.filter((c) => c.id !== staffProfile?.id));
      })
      .catch((err) => {
        if (!active) return;
        setColleaguesError(err instanceof Error ? err.message : 'Unable to load active staff list.');
      })
      .finally(() => {
        if (active) setColleaguesLoading(false);
      });
    return () => {
      active = false;
    };
  }, [staffProfile?.id]);

  const colleagueById = useMemo(
    () => new Map(colleagues.map((c) => [c.id, c])),
    [colleagues]
  );

  const availableColleagues = useMemo(
    () => colleagues.filter((c) => !handovers.some((h) => h.assigneeStaffId === c.id)),
    [colleagues, handovers]
  );

  function handleAddHandoverAssignee(staffIdToAdd: string) {
    if (!staffIdToAdd) return;
    if (handovers.some((h) => h.assigneeStaffId === staffIdToAdd)) return;
    setHandovers((prev) => [...prev, { assigneeStaffId: staffIdToAdd, taskSummary: '' }]);
    setSelectedHandoverStaffId('');
  }

  function handleUpdateHandoverTask(staffIdToUpdate: string, taskSummary: string) {
    setHandovers((prev) =>
      prev.map((h) => (h.assigneeStaffId === staffIdToUpdate ? { ...h, taskSummary } : h))
    );
  }

  function handleRemoveHandoverAssignee(staffIdToRemove: string) {
    setHandovers((prev) => prev.filter((h) => h.assigneeStaffId !== staffIdToRemove));
  }

  const effectiveEndDate = leaveDuration === 'FULL_DAY' ? endDate : startDate;
  const classification = useMemo(
    () =>
      determineAutoLeaveType(
        startDate,
        effectiveEndDate,
        rules,
        requests,
        cutoffConfig,
        leaveDuration
      ),
    [startDate, effectiveEndDate, rules, requests, cutoffConfig, leaveDuration]
  );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const validationErrors = validateLeaveDraft(
      {
        leaveType: classification.leaveType,
        leaveDuration,
        startDate,
        endDate: effectiveEndDate,
        reason,
      },
      rules,
      requests,
      cutoffConfig
    );
    if (handovers.some((h) => !h.taskSummary.trim())) {
      validationErrors.push('Please enter handover task details for every selected staff member.');
    }
    if (validationErrors.length > 0) {
      setErrors(validationErrors);
      return;
    }

    setSaving(true);
    setErrors([]);
    try {
      await applyLeave({
        leaveType: classification.leaveType,
        leaveDuration,
        startDate,
        endDate: effectiveEndDate,
        reason: reason.trim(),
        handovers,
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
            <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 space-y-1">
              {errors.map((err, idx) => (
                <div key={idx}>{err}</div>
              ))}
            </div>
          )}

          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
              Leave Duration *
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'FULL_DAY', label: 'Full Day' },
                  { id: 'FIRST_HALF', label: 'First Half' },
                  { id: 'SECOND_HALF', label: 'Second Half' },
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
            <div>
              <div className="font-semibold text-indigo-900 dark:text-indigo-200">
                {classification.label} • {classification.effectiveDays} day(s)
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
              rows={2}
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Enter reason for leave..."
              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            />
          </div>

          {/* Multi-Staff Handover Assignment */}
          <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-indigo-600" />
                <span>Handover Tasks to Staff (Optional / Multi-Select)</span>
              </div>
              <span className="text-[10px] text-slate-400">
                Notifies selected staff, HR &amp; CEO
              </span>
            </div>

            <div className="flex items-center gap-2">
              <select
                value={selectedHandoverStaffId}
                disabled={colleaguesLoading}
                onChange={(e) => handleAddHandoverAssignee(e.target.value)}
                className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 disabled:opacity-60"
              >
                <option value="">
                  {colleaguesLoading
                    ? 'Loading active staff members...'
                    : colleaguesError
                    ? 'Staff list unavailable (run DB migration)'
                    : availableColleagues.length === 0
                    ? 'No more active staff members available'
                    : '+ Select staff member to assign handover task...'}
                </option>
                {availableColleagues.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.fullName} ({c.employeeCode}) · {c.department}
                  </option>
                ))}
              </select>
              {selectedHandoverStaffId && (
                <button
                  type="button"
                  onClick={() => handleAddHandoverAssignee(selectedHandoverStaffId)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600 text-white font-semibold hover:bg-indigo-700"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add
                </button>
              )}
            </div>

            {colleaguesError && (
              <div className="text-[11px] text-amber-700 dark:text-amber-300">
                Could not load staff list: {colleaguesError}
              </div>
            )}

            {handovers.length > 0 && (
              <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                {handovers.map((h) => {
                  const colleague = colleagueById.get(h.assigneeStaffId);
                  return (
                    <div
                      key={h.assigneeStaffId}
                      className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-semibold text-slate-800 dark:text-slate-200 text-[11px]">
                          {colleague?.fullName || h.assigneeStaffId}{' '}
                          <span className="font-mono text-slate-400">
                            ({colleague?.employeeCode || '—'})
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveHandoverAssignee(h.assigneeStaffId)}
                          className="text-slate-400 hover:text-red-600 p-0.5"
                          title="Remove assignee"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <input
                        type="text"
                        required
                        value={h.taskSummary}
                        onChange={(e) => handleUpdateHandoverTask(h.assigneeStaffId, e.target.value)}
                        placeholder={`Enter handover task for ${colleague?.fullName || 'staff'}...`}
                        className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-[11px]"
                      />
                    </div>
                  );
                })}
              </div>
            )}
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
