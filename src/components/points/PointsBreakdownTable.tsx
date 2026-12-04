/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ArrowDownRight, ArrowUpRight, Award } from 'lucide-react';
import React from 'react';
import type { StaffPoint } from '../../types';

interface PointsBreakdownTableProps {
  points: StaffPoint[];
  staffNamesById?: Map<string, string>;
  showStaffColumn?: boolean;
}

export const PointsBreakdownTable: React.FC<PointsBreakdownTableProps> = ({
  points,
  staffNamesById,
  showStaffColumn = false,
}) => {
  return (
    <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase tracking-wider text-[11px]">
            <tr>
              {showStaffColumn && <th className="py-3 px-4 font-semibold">Employee</th>}
              <th className="py-3 px-4 font-semibold">Category</th>
              <th className="py-3 px-4 font-semibold">Period</th>
              <th className="py-3 px-4 font-semibold">Reason</th>
              <th className="py-3 px-4 font-semibold text-right">Points</th>
              <th className="py-3 px-4 font-semibold">Date</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {points.length === 0 ? (
              <tr>
                <td colSpan={showStaffColumn ? 6 : 5} className="py-10 text-center text-slate-400">
                  <Award className="w-6 h-6 mx-auto mb-2 opacity-40" />
                  No point entries recorded for this selection.
                </td>
              </tr>
            ) : (
              points.map((pt) => {
                const isPos = pt.pointType === 'POSITIVE';
                return (
                  <tr key={pt.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                    {showStaffColumn && (
                      <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">
                        {staffNamesById?.get(pt.staffId) || pt.staffId}
                      </td>
                    )}
                    <td className="py-3 px-4">
                      <span className="inline-flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
                        {isPos ? (
                          <ArrowUpRight className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <ArrowDownRight className="w-3.5 h-3.5 text-rose-600" />
                        )}
                        {pt.category.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono">{pt.periodId}</td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-400">
                      {pt.reason || '—'}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono font-semibold ${
                        isPos ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {isPos ? `+${pt.points.toFixed(2)}` : `-${pt.points.toFixed(2)}`}
                    </td>
                    <td className="py-3 px-4 text-slate-500">
                      {new Date(pt.createdAt).toLocaleDateString('en-IN')}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
