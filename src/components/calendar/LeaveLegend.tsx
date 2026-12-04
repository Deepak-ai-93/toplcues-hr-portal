/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';

export const LeaveLegend: React.FC = () => (
  <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-400">
    <span className="inline-flex items-center gap-1.5">
      <span className="w-2.5 h-2.5 rounded-full bg-blue-500" />
      Casual Leave (CL)
    </span>
    <span className="inline-flex items-center gap-1.5">
      <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
      Emergency Leave (EL)
    </span>
    <span className="inline-flex items-center gap-1.5">
      <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
      Leave Without Pay (LWP)
    </span>
  </div>
);
