/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { CheckCircle2, IndianRupee, XCircle } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { listExpenseClaims, listStaff, reviewExpenseClaim } from '../../lib/api';
import { useAuth } from '../../lib/authContext';
import { formatIndianCurrency } from '../../lib/payrollCalculator';
import type { ExpenseClaim, ExpenseClaimStatus, ExpenseClaimType, StaffProfile } from '../../types';

const STATUS_LABELS: Record<ExpenseClaimStatus, string> = {
  PENDING: 'Pending HR',
  HR_APPROVED: 'HR Approved (Pending CEO)',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
};

const STATUS_STYLES: Record<ExpenseClaimStatus, string> = {
  PENDING: 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
  HR_APPROVED: 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300',
  APPROVED: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
  REJECTED: 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300',
};

const CLAIM_LABELS: Record<ExpenseClaimType, string> = {
  OUTDOOR_DAY: 'Outdoor Work (No Night Stay)',
  OUTDOOR_NIGHT_STAY: 'Outdoor Work (Stay Per Night)',
  EXTRA_HOURS: 'Extra Hours / Overtime',
  PETROL_FUEL: 'Petrol / Fuel',
  FOOD: 'Food Expense',
  TELECALLER_INCENTIVE: 'Telecaller Incentive',
  OTHER_EXPENSE: 'Other Expense',
};

export const ExpenseClaimsPage: React.FC = () => {
  const { role } = useAuth();
  const isCeo = role === 'SUPER_ADMIN';
  const isHr = role === 'HR';
  const [claims, setClaims] = useState<ExpenseClaim[]>([]);
  const [staffList, setStaffList] = useState<StaffProfile[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reviewingId, setReviewingId] = useState<string | null>(null);

  useEffect(() => {
    setIsLoading(true);
    setLoadError(null);
    Promise.all([listExpenseClaims(), listStaff()])
      .then(([claimRows, staffRows]) => {
        setClaims(claimRows);
        setStaffList(staffRows);
      })
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : 'Failed to load expense claims.');
      })
      .finally(() => setIsLoading(false));
  }, []);

  const staffById = useMemo(() => new Map(staffList.map((s) => [s.id, s])), [staffList]);

  async function handleReview(id: string, decision: 'APPROVE' | 'REJECT') {
    let note: string | undefined;
    if (decision === 'REJECT') {
      const promptValue = window.prompt('Enter rejection reason (optional):');
      if (promptValue === null) return;
      note = promptValue.trim() || undefined;
    }
    setReviewingId(id);
    try {
      const updated = await reviewExpenseClaim(id, decision, note);
      setClaims((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to update claim.');
    } finally {
      setReviewingId(null);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
          Expenses & Incentives
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Two-step approval: HR reviews first, then CEO final approval. Approved outdoor work and extra hours pay are automatically added to payroll.
        </p>
      </div>

      {loadError && (
        <div className="p-3 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
          {loadError}
        </div>
      )}

      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-3 px-4 font-semibold">Employee</th>
                <th className="py-3 px-4 font-semibold">Date</th>
                <th className="py-3 px-4 font-semibold">Category</th>
                <th className="py-3 px-4 font-semibold">Description</th>
                <th className="py-3 px-4 font-semibold text-right">Amount</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    Loading claims...
                  </td>
                </tr>
              ) : claims.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-400">
                    <IndianRupee className="w-6 h-6 mx-auto mb-2 opacity-40" />
                    No expense or incentive claims found.
                  </td>
                </tr>
              ) : (
                claims.map((c) => {
                  const staff = staffById.get(c.staffId);
                  return (
                    <tr key={c.id}>
                      <td className="py-3 px-4 font-semibold">
                        {staff?.fullName || c.staffId}
                      </td>
                      <td className="py-3 px-4 font-mono">{c.expenseDate}</td>
                      <td className="py-3 px-4">{CLAIM_LABELS[c.claimType]}</td>
                      <td className="py-3 px-4 max-w-xs truncate">{c.description}</td>
                      <td className="py-3 px-4 text-right font-mono font-semibold">
                        {formatIndianCurrency(c.amount)}
                      </td>
                      <td className="py-3 px-4">
                        <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-medium ${STATUS_STYLES[c.status]}`}>
                          {STATUS_LABELS[c.status]}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        {(c.status === 'PENDING' && isHr) || (c.status === 'HR_APPROVED' && isCeo) ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={reviewingId === c.id}
                              onClick={() => void handleReview(c.id, 'APPROVE')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              {reviewingId === c.id
                                ? 'Saving...'
                                : isCeo
                                ? 'Final Approve'
                                : 'Approve (HR)'}
                            </button>
                            <button
                              type="button"
                              disabled={reviewingId === c.id}
                              onClick={() => void handleReview(c.id, 'REJECT')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-50"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              Reject
                            </button>
                          </div>
                        ) : c.status === 'PENDING' && isCeo ? (
                          <span className="text-[11px] text-amber-600 font-medium">Awaiting HR</span>
                        ) : c.status === 'HR_APPROVED' && isHr ? (
                          <span className="text-[11px] text-sky-600 font-medium">Awaiting CEO</span>
                        ) : (
                          <span className="text-slate-400">Reviewed</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
