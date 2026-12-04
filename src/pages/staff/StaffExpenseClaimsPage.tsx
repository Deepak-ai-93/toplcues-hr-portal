/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Plus, Receipt, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { listExpenseClaims, submitExpenseClaim } from '../../lib/api';
import { useAuth } from '../../lib/authContext';
import { formatIndianCurrency } from '../../lib/payrollCalculator';
import type { ExpenseClaim, ExpenseClaimType } from '../../types';

const CLAIM_LABELS: Record<ExpenseClaimType, string> = {
  PETROL_FUEL: 'Petrol / Fuel Reimbursement',
  FOOD: 'Food Expense',
  TELECALLER_INCENTIVE: 'Telecaller Incentive',
  OTHER_EXPENSE: 'Other Work Expense',
};

export const StaffExpenseClaimsPage: React.FC = () => {
  const { staffProfile } = useAuth();
  const [claims, setClaims] = useState<ExpenseClaim[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [claimType, setClaimType] = useState<ExpenseClaimType>('PETROL_FUEL');
  const [expenseDate, setExpenseDate] = useState(new Date().toISOString().slice(0, 10));
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!staffProfile?.id) return;
    setIsLoading(true);
    listExpenseClaims(staffProfile.id)
      .then(setClaims)
      .finally(() => setIsLoading(false));
  }, [staffProfile?.id]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0 || !description.trim()) return;
    setSaving(true);
    try {
      const created = await submitExpenseClaim({
        claimType,
        expenseDate,
        amount: numericAmount,
        description: description.trim(),
      });
      setClaims((prev) => [created, ...prev]);
      setIsModalOpen(false);
      setAmount('');
      setDescription('');
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to submit claim.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Expenses & Telecaller Incentives
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Submit approved work-related reimbursements (petrol, food, other) and telecaller incentive claims.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setIsModalOpen(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700"
        >
          <Plus className="w-4 h-4" />
          New Claim
        </button>
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-3 px-4 font-semibold">Date</th>
                <th className="py-3 px-4 font-semibold">Category</th>
                <th className="py-3 px-4 font-semibold">Description</th>
                <th className="py-3 px-4 font-semibold text-right">Amount</th>
                <th className="py-3 px-4 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {isLoading ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400">
                    Loading claims...
                  </td>
                </tr>
              ) : claims.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-slate-400">
                    <Receipt className="w-6 h-6 mx-auto mb-2 opacity-40" />
                    No expense or incentive claims submitted yet.
                  </td>
                </tr>
              ) : (
                claims.map((c) => (
                  <tr key={c.id}>
                    <td className="py-3 px-4 font-mono">{c.expenseDate}</td>
                    <td className="py-3 px-4 font-medium">{CLAIM_LABELS[c.claimType]}</td>
                    <td className="py-3 px-4">{c.description}</td>
                    <td className="py-3 px-4 text-right font-mono font-semibold">
                      {formatIndianCurrency(c.amount)}
                    </td>
                    <td className="py-3 px-4 font-semibold">{c.status}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 w-full max-w-md shadow-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Submit Expense / Incentive Claim
              </h3>
              <button type="button" onClick={() => setIsModalOpen(false)} className="p-1 rounded hover:bg-slate-100">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="p-4 space-y-3 text-xs">
              <div>
                <label className="block font-medium mb-1">Category *</label>
                <select
                  value={claimType}
                  onChange={(e) => setClaimType(e.target.value as ExpenseClaimType)}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  {Object.entries(CLAIM_LABELS).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Date *</label>
                  <input
                    type="date"
                    required
                    value={expenseDate}
                    onChange={(e) => setExpenseDate(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Amount (INR) *</label>
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium mb-1">Details / Bill Reference *</label>
                <textarea
                  rows={3}
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Trip details, bill number, or telecaller campaign details..."
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-3 py-1.5 rounded-lg font-medium text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-3.5 py-1.5 rounded-lg font-semibold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {saving ? 'Submitting...' : 'Submit Claim'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
