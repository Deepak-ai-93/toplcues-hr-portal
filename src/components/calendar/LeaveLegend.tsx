/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import type { LeaveType } from '../../types';

interface LeaveLegendProps {
  activeFilter?: LeaveType | 'ALL';
  onFilterChange?: (filter: LeaveType | 'ALL') => void;
}

const ITEMS: Array<{ key: LeaveType | 'ALL'; label: string; dotClass: string; activeClass: string }> = [
  {
    key: 'ALL',
    label: 'All',
    dotClass: 'bg-slate-400',
    activeClass: 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 border-slate-900 dark:border-slate-100',
  },
  {
    key: 'CL',
    label: 'Casual (CL)',
    dotClass: 'bg-blue-500',
    activeClass: 'bg-blue-600 text-white border-blue-600',
  },
  {
    key: 'EL',
    label: 'Emergency (EL)',
    dotClass: 'bg-amber-500',
    activeClass: 'bg-amber-500 text-white border-amber-500',
  },
  {
    key: 'LWP',
    label: 'Unpaid (LWP)',
    dotClass: 'bg-rose-500',
    activeClass: 'bg-rose-600 text-white border-rose-600',
  },
];

export const LeaveLegend: React.FC<LeaveLegendProps> = ({
  activeFilter = 'ALL',
  onFilterChange,
}) => (
  <div className="flex flex-wrap items-center gap-2 text-xs">
    {ITEMS.map((item) => {
      const isActive = activeFilter === item.key;
      if (!onFilterChange) {
        if (item.key === 'ALL') return null;
        return (
          <span key={item.key} className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
            <span className={`w-2.5 h-2.5 rounded-full ${item.dotClass}`} />
            {item.label}
          </span>
        );
      }

      return (
        <button
          key={item.key}
          type="button"
          onClick={() => onFilterChange(item.key)}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-semibold transition-all ${
            isActive
              ? item.activeClass
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
          }`}
        >
          <span className={`w-2 h-2 rounded-full ${isActive ? 'bg-white' : item.dotClass}`} />
          {item.label}
        </button>
      );
    })}
  </div>
);
