/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Award, MinusCircle, PlusCircle } from 'lucide-react';
import React from 'react';
import type { PointsSummary } from '../../types';

interface PointsSummaryCardProps {
  summary: PointsSummary;
  title?: string;
}

export const PointsSummaryCard: React.FC<PointsSummaryCardProps> = ({
  summary,
  title = 'Points Summary',
}) => {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-xs">
        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span>Positive Points</span>
          <PlusCircle className="w-4 h-4 text-emerald-600" />
        </div>
        <div className="mt-2 text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
          +{summary.totalPositive.toFixed(2)}
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-xs">
        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span>Negative Deductions</span>
          <MinusCircle className="w-4 h-4 text-rose-600" />
        </div>
        <div className="mt-2 text-2xl font-bold text-rose-600 dark:text-rose-400 tabular-nums">
          -{summary.totalNegative.toFixed(2)}
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-xs">
        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span>{title} (Net)</span>
          <Award className="w-4 h-4 text-indigo-600" />
        </div>
        <div
          className={`mt-2 text-2xl font-bold tabular-nums ${
            summary.netPoints >= 0
              ? 'text-indigo-600 dark:text-indigo-400'
              : 'text-rose-600 dark:text-rose-400'
          }`}
        >
          {summary.netPoints >= 0 ? `+${summary.netPoints.toFixed(2)}` : summary.netPoints.toFixed(2)}
        </div>
      </div>
    </div>
  );
};
