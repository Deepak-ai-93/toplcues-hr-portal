/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { motion } from 'motion/react';
import React from 'react';
import type { StaffProfile } from '../../types';

interface StaffAvatarProps {
  staff?: Pick<StaffProfile, 'id' | 'employeeCode' | 'fullName' | 'googleEmail' | 'profilePhotoUrl'> | null;
  photoUrlOverride?: string;
  size?: 'sm' | 'md' | 'lg';
}

export function isDeepakBagada(
  staff?: Pick<StaffProfile, 'id' | 'employeeCode' | 'fullName' | 'googleEmail'> | null
): boolean {
  if (!staff) return false;
  return (
    staff.id === 'staff_dbagada910' ||
    staff.employeeCode === 'EMP-004' ||
    (staff.fullName || '').toLowerCase().includes('deepak bagada') ||
    (staff.googleEmail || '').toLowerCase().includes('dbagada')
  );
}

const SIZE_CLASSES: Record<'sm' | 'md' | 'lg', { box: string; text: string; radius: string; badge: string }> = {
  sm: { box: 'w-9 h-9', text: 'text-xs', radius: 'rounded-xl', badge: 'w-3.5 h-3.5 -top-1 -right-1' },
  md: { box: 'w-12 h-12', text: 'text-sm', radius: 'rounded-xl', badge: 'w-4 h-4 -top-1 -right-1' },
  lg: { box: 'w-16 h-16', text: 'text-xl', radius: 'rounded-2xl', badge: 'w-5 h-5 -top-1.5 -right-1.5' },
};

export const StaffAvatar: React.FC<StaffAvatarProps> = ({
  staff,
  photoUrlOverride,
  size = 'md',
}) => {
  const cfg = SIZE_CLASSES[size];
  const photoUrl = photoUrlOverride ?? staff?.profilePhotoUrl;
  const initials = staff?.fullName
    ? staff.fullName
        .split(' ')
        .map((n) => n[0])
        .slice(0, 2)
        .join('')
    : 'TC';

  const highlighted = isDeepakBagada(staff);

  const inner = (
    <div
      className={`${cfg.box} ${cfg.radius} overflow-hidden bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 font-bold ${cfg.text} flex items-center justify-center border border-slate-200 dark:border-slate-700 shrink-0`}
    >
      {photoUrl ? (
        <img src={photoUrl} alt={staff?.fullName || 'Employee'} className="w-full h-full object-cover" />
      ) : (
        initials
      )}
    </div>
  );

  if (!highlighted) {
    return inner;
  }

  return (
    <motion.div
      className="relative inline-flex shrink-0"
      whileHover={{ scale: 1.06 }}
      transition={{ type: 'spring', stiffness: 320, damping: 18 }}
    >
      <motion.div
        aria-hidden="true"
        animate={{ opacity: [0.65, 1, 0.65], scale: [1, 1.04, 1] }}
        transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
        className={`absolute -inset-0.5 ${cfg.radius} bg-linear-to-tr from-amber-400 via-indigo-500 to-emerald-400 blur-[2px]`}
      />
      <div className={`relative ${cfg.radius} p-[2px] bg-linear-to-tr from-amber-400 via-indigo-500 to-emerald-400`}>
        <div className={`${cfg.radius} bg-white dark:bg-slate-900`}>{inner}</div>
      </div>
      <motion.span
        title="DB Featured Profile"
        animate={{ scale: [1, 1.18, 1] }}
        transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
        className={`absolute ${cfg.badge} rounded-full bg-amber-400 text-slate-950 flex items-center justify-center shadow-sm ring-2 ring-white dark:ring-slate-900 font-extrabold tracking-tighter leading-none ${
          size === 'sm' ? 'text-[7px]' : size === 'md' ? 'text-[8px]' : 'text-[9px]'
        }`}
      >
        DB
      </motion.span>
    </motion.div>
  );
};
