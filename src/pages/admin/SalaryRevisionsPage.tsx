/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Plus, TrendingUp } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { SalaryRevisionModal } from '../../components/admin/SalaryRevisionModal';
import { SalaryRevisionReviewModal } from '../../components/admin/SalaryRevisionReviewModal';
import { listSalaryRevisions, listStaff } from '../../lib/api';
import { useAuth } from '../../lib/authContext';
import { formatIndianCurrency, formatKolkataDate } from '../../lib/payrollCalculator';
import type { SalaryRevision, SalaryRevisionStatus, StaffProfile } from '../../types';

const STATUS_BADGE: Record<SalaryRevisionStatus, string> = {
  PENDING_HR: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  PENDING_CEO: 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300',
  APPROVED: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
  REJECTED: 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300',
};

export const SalaryRevisionsPage: React.FC = () => {
  const { role } = useAuth();
  const [revisions, setRevisions] = useState<SalaryRevision[]>([]);
  const [staffList, setStaffList] = useState<StaffProfile[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [reviewing, setReviewing] = useState<SalaryRevision | null>(null);

  useEffect(() => {
    setIsLoading(true);
    setLoadError(null);
    Promise.all([listSalaryRevisions(), listStaff()])
      .then(([revRows, staffRows]) => {
        setRevisions(revRows);
        setStaffList(staffRows);
      })
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : 'Failed to load salary revisions.');
      })
      .finally(() => setIsLoading(false));
  }, []);

  const staffById = useMemo(
    () => new Map(staffList.map((s) => [s.id, s])),
    [staffList]
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">Salary Revisions</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Two-step HR → CEO salary revision approval workflow. Approved revisions update staff compensation & history.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setIsCreateOpen(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700"
        >
          <Plus className="w-4 h-4" />
          Propose Revision
        </button>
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
                <th className="py-3 px-4 font-semibold text-right">Current</th>
                <th className="py-3 px-4 font-semibold text-right">Proposed</th>
                <th className="py-3 px-4 font-semibold">Effective</th>
                <th className="py-3 px-4 font-semibold">Reason</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    Loading salary revisions...
                  </td>
                </tr>
              ) : revisions.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-400">
                    <TrendingUp className="w-6 h-6 mx-auto mb-2 opacity-40" />
                    No salary revisions proposed yet.
                  </td>
                </tr>
              ) : (
                revisions.map((rev) => {
                  const staff = staffById.get(rev.staffId);
                  return (
                    <tr key={rev.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {staff?.fullName || rev.staffId}
                        </div>
                        <div className="text-[11px] text-slate-500">{staff?.employeeCode}</div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono">
                        {formatIndianCurrency(rev.currentSalary)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-indigo-600 dark:text-indigo-400">
                        {formatIndianCurrency(rev.proposedSalary)}
                      </td>
                      <td className="py-3 px-4">{formatKolkataDate(rev.effectiveFrom)}</td>
                      <td className="py-3 px-4 max-w-xs truncate">{rev.reason}</td>
                      <td className="py-3 px-4">
                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${STATUS_BADGE[rev.status]}`}>
                          {rev.status.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => setReviewing(rev)}
                          className="px-2.5 py-1 rounded-lg text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700"
                        >
                          {(rev.status === 'PENDING_HR' && (role === 'HR' || role === 'SUPER_ADMIN')) ||
                          (rev.status === 'PENDING_CEO' && role === 'SUPER_ADMIN')
                            ? 'Review'
                            : 'View'}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {isCreateOpen && (
        <SalaryRevisionModal
          staffList={staffList}
          onClose={() => setIsCreateOpen(false)}
          onCreated={(created) => {
            setRevisions((prev) => [created, ...prev]);
            setIsCreateOpen(false);
          }}
        />
      )}

      {reviewing && role && (
        <SalaryRevisionReviewModal
          revision={reviewing}
          staff={staffById.get(reviewing.staffId)}
          role={role}
          onClose={() => setReviewing(null)}
          onReviewed={(updated) => {
            setRevisions((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
            if (updated.status === 'APPROVED') {
              void listStaff().then(setStaffList).catch(() => {});
            }
            setReviewing(null);
          }}
        />
      )}
    </div>
  );
};
