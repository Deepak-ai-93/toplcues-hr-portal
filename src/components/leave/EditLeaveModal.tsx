/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { AlertTriangle, CalendarDays, Save, X } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { updateLeaveRecord } from '../../lib/api';
import { countInclusiveDays, MAX_HOURLY_LEAVE_HOURS, MIN_HOURLY_LEAVE_HOURS } from '../../lib/leaveRules';
import { formatKolkataDate } from '../../lib/payrollCalculator';
import type { LeaveDuration, LeaveRequest, LeaveStatus, LeaveType } from '../../types';

interface EditLeaveModalProps {
  request: LeaveRequest;
  staffName: string;
  actorRole: 'HR' | 'SUPER_ADMIN';
  onClose: () => void;
  onSaved: (message: string) => void;
}

const STATUS_LABELS: Record<LeaveStatus, string> = {
  PENDING: 'Pending HR',
  HR_APPROVED: 'HR Approved (Pending CEO)',
  APPROVED: 'Final Approved (CEO)',
  REJECTED: 'Rejected',
  CANCELLED: 'Cancelled',
};

export const EditLeaveModal: React.FC<EditLeaveModalProps> = ({
  request,
  staffName,
  actorRole,
  onClose,
  onSaved,
}) => {
  const isCeo = actorRole === 'SUPER_ADMIN';
  const [leaveType, setLeaveType] = useState<LeaveType>(request.leaveType);
  const [leaveDuration, setLeaveDuration] = useState<LeaveDuration>(
    request.leaveDuration && request.leaveDuration !== 'HOURLY' ? request.leaveDuration : 'FULL_DAY'
  );
  const [leaveHours, setLeaveHours] = useState<string>(String(request.leaveHours ?? 1));
  const [startDate, setStartDate] = useState<string>(request.startDate);
  const [endDate, setEndDate] = useState<string>(request.endDate);
  const [reason, setReason] = useState<string>(request.reason || '');
  const [status, setStatus] = useState<LeaveStatus>(request.status);
  const [note, setNote] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<boolean>(false);

  const effectiveEndDate = leaveDuration === 'FULL_DAY' ? endDate : startDate;
  const parsedHours = Number(leaveHours) || 0;

  const computedDays = useMemo(() => {
    if (leaveDuration === 'HOURLY') return 0;
    if (leaveDuration === 'FIRST_HALF' || leaveDuration === 'SECOND_HALF') return 0.5;
    return countInclusiveDays(startDate, effectiveEndDate);
  }, [leaveDuration, startDate, effectiveEndDate]);

  const statusOptions: LeaveStatus[] = isCeo
    ? ['PENDING', 'HR_APPROVED', 'APPROVED', 'REJECTED', 'CANCELLED']
    : ['PENDING', 'HR_APPROVED'];

  const affectsApproved = request.status === 'APPROVED' || status === 'APPROVED';

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!reason.trim()) {
      setError('A reason is required.');
      return;
    }
    if (leaveDuration !== 'FULL_DAY' && startDate !== effectiveEndDate) {
      setError('Half-day and hourly leave must be for a single date.');
      return;
    }
    if (leaveDuration === 'HOURLY' && (parsedHours < MIN_HOURLY_LEAVE_HOURS || parsedHours > MAX_HOURLY_LEAVE_HOURS)) {
      setError(`Hourly leave must be between ${MIN_HOURLY_LEAVE_HOURS} and ${MAX_HOURLY_LEAVE_HOURS} hours (minimum 30 minutes).`);
      return;
    }
    if (request.status === 'APPROVED' && !note.trim()) {
      setError('Please add an admin note explaining why an approved leave is being edited (it affects payroll/points).');
      return;
    }

    setSaving(true);
    try {
      await updateLeaveRecord({
        requestId: request.id,
        leaveType,
        leaveDuration,
        leaveHours: leaveDuration === 'HOURLY' ? parsedHours : undefined,
        startDate,
        endDate: effectiveEndDate,
        reason: reason.trim(),
        status,
        note: note.trim() || undefined,
      });
      onSaved(
        `Leave updated: ${leaveType} (${startDate === effectiveEndDate ? startDate : `${startDate} → ${effectiveEndDate}`}) saved. Audit log recorded and ${staffName} notified.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update leave request.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-900 w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl max-h-[90vh] overflow-y-auto">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-indigo-600" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Edit Leave Request — {staffName}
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
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300">
            Current: <span className="font-mono font-semibold">{request.leaveType}</span> ·{' '}
            {formatKolkataDate(request.startDate)} → {formatKolkataDate(request.endDate)} ·{' '}
            {request.leaveDuration === 'HOURLY' ? `${request.leaveHours ?? 0} hr` : `${request.days} day(s)`} ·{' '}
            {STATUS_LABELS[request.status]}
          </div>

          {affectsApproved && (
            <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 flex items-start gap-2 text-[11px] text-amber-800 dark:text-amber-200">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                This leave is (or will be) Final Approved. Changing dates/type updates CL/EL/LWP balance, points and
                (for hourly) early-leave payroll sync. An admin note is mandatory and the change is audit-logged.
              </span>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-[11px] text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Leave Type *</label>
              <select
                value={leaveType}
                onChange={(e) => setLeaveType(e.target.value as LeaveType)}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              >
                <option value="CL">CL (Casual Leave)</option>
                <option value="EL">EL (Emergency Leave)</option>
                <option value="LWP">LWP (Leave Without Pay)</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Leave Duration *</label>
              <select
                value={leaveDuration}
                onChange={(e) => {
                  const next = e.target.value as LeaveDuration;
                  setLeaveDuration(next);
                  if (next !== 'FULL_DAY') setEndDate(startDate);
                }}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              >
                <option value="FULL_DAY">Full Day</option>
                <option value="FIRST_HALF">First Half</option>
                <option value="SECOND_HALF">Second Half</option>
                <option value="HOURLY">Hourly</option>
              </select>
            </div>
          </div>

          {leaveDuration === 'HOURLY' && (
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Leave Hours (Min 0.5 hr / 30 min – Max {MAX_HOURLY_LEAVE_HOURS} hrs) *
              </label>
              <input
                type="number"
                min={MIN_HOURLY_LEAVE_HOURS}
                max={MAX_HOURLY_LEAVE_HOURS}
                step="0.5"
                required
                value={leaveHours}
                onChange={(e) => setLeaveHours(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Start Date *</label>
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
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">End Date *</label>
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

          <div className="p-2.5 rounded-lg bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900 text-[11px] text-indigo-800 dark:text-indigo-200">
            New total:{' '}
            <span className="font-semibold">
              {leaveDuration === 'HOURLY'
                ? `${parsedHours} hr(s) (hourly leave, 0 leave days — ₹50/hr early leave)`
                : `${computedDays} day(s) (${formatKolkataDate(startDate)} → ${formatKolkataDate(effectiveEndDate)})`}
            </span>
          </div>

          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Leave Reason *</label>
            <textarea
              rows={2}
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Status *</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as LeaveStatus)}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              >
                {statusOptions.map((option) => (
                  <option key={option} value={option}>
                    {STATUS_LABELS[option]}
                  </option>
                ))}
              </select>
              {!isCeo && (
                <p className="text-[10px] text-slate-500 mt-1">HR can save as Pending or HR-Approved only.</p>
              )}
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Admin Note {request.status === 'APPROVED' ? '*' : '(optional)'}
              </label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Why is this leave being edited?"
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>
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
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-semibold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
