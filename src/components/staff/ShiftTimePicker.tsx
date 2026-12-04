/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';

export function formatTime12h(hhmm?: string): string {
  const raw = (hhmm || '09:00').trim();
  const [hStr, mStr] = raw.split(':');
  const h24 = Number.parseInt(hStr ?? '9', 10);
  const mins = (mStr ?? '00').padStart(2, '0').slice(0, 2);
  if (!Number.isFinite(h24)) return '09:00 AM';
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${mins} ${period}`;
}

function parse24To12(hhmm: string): { hour12: string; minute: string; period: 'AM' | 'PM' } {
  const [hStr, mStr] = (hhmm || '09:00').split(':');
  const h24 = Number.parseInt(hStr ?? '9', 10);
  const minute = (mStr ?? '00').padStart(2, '0').slice(0, 2);
  const safeH = Number.isFinite(h24) ? Math.max(0, Math.min(23, h24)) : 9;
  const period: 'AM' | 'PM' = safeH >= 12 ? 'PM' : 'AM';
  const h12 = safeH % 12 === 0 ? 12 : safeH % 12;
  return { hour12: String(h12).padStart(2, '0'), minute, period };
}

function to24h(hour12: string, minute: string, period: 'AM' | 'PM'): string {
  let h = Number.parseInt(hour12, 10);
  if (!Number.isFinite(h) || h < 1 || h > 12) h = 9;
  if (period === 'AM') {
    h = h === 12 ? 0 : h;
  } else {
    h = h === 12 ? 12 : h + 12;
  }
  return `${String(h).padStart(2, '0')}:${minute.padStart(2, '0')}`;
}

interface ShiftTimePickerProps {
  label: string;
  value: string;
  onChange: (value24h: string) => void;
}

const HOURS_12 = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'));
const BASE_MINUTES = ['00', '15', '30', '45'];

export const ShiftTimePicker: React.FC<ShiftTimePickerProps> = ({ label, value, onChange }) => {
  const { hour12, minute, period } = parse24To12(value);
  const minuteOptions = BASE_MINUTES.includes(minute) ? BASE_MINUTES : [...BASE_MINUTES, minute].sort();

  const selectClass =
    'px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs';

  return (
    <div>
      <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">{label}</label>
      <div className="flex items-center gap-1.5">
        <select
          aria-label={`${label} hour`}
          value={hour12}
          onChange={(e) => onChange(to24h(e.target.value, minute, period))}
          className={`${selectClass} flex-1`}
        >
          {HOURS_12.map((h) => (
            <option key={h} value={h}>
              {h}
            </option>
          ))}
        </select>
        <span className="text-slate-400 font-bold">:</span>
        <select
          aria-label={`${label} minute`}
          value={minute}
          onChange={(e) => onChange(to24h(hour12, e.target.value, period))}
          className={`${selectClass} flex-1`}
        >
          {minuteOptions.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <select
          aria-label={`${label} AM/PM`}
          value={period}
          onChange={(e) => onChange(to24h(hour12, minute, e.target.value as 'AM' | 'PM'))}
          className={`${selectClass} w-16 font-semibold`}
        >
          <option value="AM">AM</option>
          <option value="PM">PM</option>
        </select>
      </div>
    </div>
  );
};
