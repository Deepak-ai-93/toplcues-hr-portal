/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Mail, Phone } from 'lucide-react';
import React from 'react';

const HR_PHONE = '+91 9662311895';

export const StaffHelpPage: React.FC = () => {
  return (
    <div className="space-y-6">
      <div className="pb-2 border-b border-slate-200 dark:border-slate-800">
        <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          Help / Contact TL &amp; HR
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Need assistance with attendance, leave, or salary slips? Reach out directly to the Topclues TL &amp; HR desk.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Direct TL & HR Contact */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 space-y-4 shadow-xs">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Direct TL &amp; HR Contact
          </h2>

          <div className="space-y-3 text-xs">
            <a
              href="mailto:unicorn@topclues.in"
              className="flex items-center gap-2.5 text-slate-700 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors"
            >
              <Mail className="w-4 h-4 text-indigo-600 shrink-0" />
              <span>unicorn@topclues.in</span>
            </a>

            <div className="flex items-center gap-2.5 text-slate-700 dark:text-slate-300">
              <Phone className="w-4 h-4 text-slate-500 shrink-0" />
              <a
                href={`tel:${HR_PHONE.replace(/\s+/g, '')}`}
                className="hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors"
              >
                {HR_PHONE}
              </a>
            </div>
          </div>
        </div>

        {/* Payroll Guidelines */}
        <div className="bg-indigo-50 dark:bg-indigo-950/40 rounded-xl border border-indigo-200 dark:border-indigo-900/60 p-6 text-xs text-indigo-900 dark:text-indigo-200 space-y-2">
          <div className="font-bold">Payroll Guidelines</div>
          <p className="text-[11px] leading-relaxed text-indigo-800 dark:text-indigo-300">
            Salary slips are finalized on or before the 1st of each month. Employees have seven (7) business days from publication to raise adjustments before account reconciliation.
          </p>
        </div>
      </div>
    </div>
  );
};
