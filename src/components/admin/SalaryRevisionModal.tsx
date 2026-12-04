/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { TrendingUp, X } from 'lucide-react';
import React, { useState } from 'react';
import { submitSalaryRevision } from '../../lib/api';
import { formatIndianCurrency } from '../../lib/payrollCalculator';
import type { SalaryRevision, StaffProfile } from '../../types';

interface SalaryRevisionModalProps {
  staffList: StaffProfile[];
  onClose: () => void;
  onCreated: (revision: SalaryRevision) => void;
}

export const SalaryRevisionModal: React.FC<SalaryRevisionModalProps> = ({
  staffList,
  onClose,
  onCreated,
}) => {
  const activeStaff = staffList.filter((s) => s.status === 'Active');
  const [staffId, setStaffId] = useState(activeStaff[0]?.id ?? '');
  const [proposedSalary, setProposedSalary] = useState('');
  const [effectiveFrom, setEffectiveFrom] = useState(new Date().toISOString().slice(0, 10));
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedStaff = activeStaff.find((s) => s.id === staffId);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const numericSalary = Number(proposedSalary);
    if (!staffId || !Number.isFinite(numericSalary) || numericSalary <= 0) {
      setError('Please enter a valid proposed monthly salary.');
      return;
    }
    if (!reason.trim()) {
      setError('A reason for the salary revision is required.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const created = await submitSalaryRevision({
        staffId,
        proposedSalary: numericSalary,
        effectiveFrom,
        reason: reason.trim(),
      });
      onCreated(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create salary revision.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 w-full max-w-md shadow-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-indigo-600" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Propose Salary Revision
            </h3>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-3 text-xs">
          {error && (
            <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900">
              {error}
            </div>
          )}

          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Staff Member *</label>
            <select
              value={staffId}
              onChange={(e) => setStaffId(e.target.value)}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            >
              {activeStaff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.fullName} ({s.employeeCode}) — Current: {formatIndianCurrency(s.monthlySalary)}
                </option>
              ))}
            </select>
          </div>

          {selectedStaff && (
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 flex justify-between">
              <span className="text-slate-500">Current Monthly Salary</span>
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {formatIndianCurrency(selectedStaff.monthlySalary)}
              </span>
            </div>
          )}

          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Proposed Monthly Salary (INR) *</label>
            <input
              type="number"
              min="1"
              step="1"
              required
              value={proposedSalary}
              onChange={(e) => setProposedSalary(e.target.value)}
              placeholder="e.g. 55000"
              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Effective From *</label>
            <input
              type="date"
              required
              value={effectiveFrom}
              onChange={(e) => setEffectiveFrom(e.target.value)}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Reason / Justification *</label>
            <textarea
              rows={3}
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Annual appraisal, role promotion, etc."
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
              disabled={saving}
              className="px-3.5 py-1.5 rounded-lg font-semibold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {saving ? 'Submitting...' : 'Submit Proposal'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
