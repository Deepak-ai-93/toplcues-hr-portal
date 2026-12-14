/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { CheckCircle2, X, XCircle } from 'lucide-react';
import React, { useState } from 'react';
import { reviewSalaryRevision } from '../../lib/api';
import { useAuth } from '../../lib/authContext';
import { formatIndianCurrency, formatKolkataDate } from '../../lib/payrollCalculator';
import type { SalaryRevision, StaffProfile, UserRole } from '../../types';

interface SalaryRevisionReviewModalProps {
  revision: SalaryRevision;
  staff?: StaffProfile;
  role: UserRole;
  onClose: () => void;
  onReviewed: (updated: SalaryRevision) => void;
}

export const SalaryRevisionReviewModal: React.FC<SalaryRevisionReviewModalProps> = ({
  revision,
  staff,
  role,
  onClose,
  onReviewed,
}) => {
  const { staffProfile } = useAuth();
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isSelf = Boolean(staffProfile && revision.staffId === staffProfile.id);
  const canAct =
    !isSelf &&
    ((revision.status === 'PENDING_HR' && (role === 'HR' || role === 'SUPER_ADMIN')) ||
      (revision.status === 'PENDING_CEO' && role === 'SUPER_ADMIN'));

  async function handleDecision(decision: 'APPROVE' | 'REJECT') {
    if (decision === 'REJECT' && !note.trim()) {
      setError('A rejection note is required.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const updated = await reviewSalaryRevision(revision.id, decision, note.trim() || undefined);
      onReviewed(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Review failed.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 w-full max-w-md shadow-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {canAct
                ? revision.status === 'PENDING_HR'
                  ? 'HR Salary Revision Review'
                  : 'CEO Final Salary Approval'
                : 'Salary Revision Details'}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {staff?.fullName || revision.staffId} • Effective {formatKolkataDate(revision.effectiveFrom)}
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 text-xs">
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-1.5">
            <div className="flex justify-between">
              <span className="text-slate-500">Current Salary</span>
              <span className="font-mono">{formatIndianCurrency(revision.currentSalary)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Proposed Salary</span>
              <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">
                {formatIndianCurrency(revision.proposedSalary)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Status</span>
              <span className="font-semibold">{revision.status.replace('_', ' ')}</span>
            </div>
            <div className="pt-1 border-t border-slate-200 dark:border-slate-700">
              <span className="text-slate-500 block">Reason</span>
              <p className="text-slate-800 dark:text-slate-200 mt-0.5">{revision.reason}</p>
            </div>
          </div>

          {error && (
            <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900">
              {error}
            </div>
          )}

          {canAct && (
            <>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Review Note (required for rejection)
                </label>
                <textarea
                  rows={2}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Optional approval note or mandatory rejection reason"
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleDecision('REJECT')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg font-semibold bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-50"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  Reject
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleDecision('APPROVE')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg font-semibold bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {revision.status === 'PENDING_HR' ? 'HR Approve' : 'CEO Final Approve'}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
