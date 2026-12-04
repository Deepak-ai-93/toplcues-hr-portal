/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Users } from 'lucide-react';
import React from 'react';

interface UnavailableStaffCountProps {
  count: number;
  label?: string;
}

export const UnavailableStaffCount: React.FC<UnavailableStaffCountProps> = ({
  count,
  label = 'staff unavailable',
}) => {
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ${
        count > 0
          ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
          : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
      }`}
    >
      <Users className="w-3.5 h-3.5" />
      {count} {label}
    </span>
  );
};
