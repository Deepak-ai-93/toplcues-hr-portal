/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Clock, ScanFace } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { listAttendanceDailyRecords } from '../../lib/api';
import { formatIstTime, formatMinutesAsHm, getTodayIstDate } from '../../lib/attendanceCalculator';
import { useAuth } from '../../lib/authContext';
import type { AttendanceDailyRecord } from '../../types';

export const StaffAttendancePage: React.FC = () => {
  const { staffProfile } = useAuth();
  const [period, setPeriod] = useState<string>(() => getTodayIstDate().slice(0, 7));
  const [rows, setRows] = useState<AttendanceDailyRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    if (!staffProfile?.id) return;
    setLoading(true);
    listAttendanceDailyRecords({ staffId: staffProfile.id, periodId: period })
      .then(setRows)
      .catch(() => setRows([]))
      .finally(() => setLoading(false));
  }, [period, staffProfile?.id]);

  const totalWorkingMin = rows.reduce((s, r) => s + r.netWorkingMinutes, 0);
  const lateDays = rows.filter((r) => r.isLate).length;
  const extraBreakMin = rows.reduce((s, r) => s + r.extraBreakMinutes, 0);
  const extraMin = rows.reduce((s, r) => s + r.extraMinutes, 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <ScanFace className="w-5 h-5 text-indigo-600" />
            My Attendance (Topclues WorkTime)
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Your daily face-scan IN/OUT punches, breaks, and working hours. Contact HR for any missed punch corrections.
          </p>
        </div>
        <input
          type="month"
          value={period}
          onChange={(e) => setPeriod(e.target.value || getTodayIstDate().slice(0, 7))}
          className="text-xs px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
        />
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div className="bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
          <div className="text-slate-500">Present Days</div>
          <div className="text-xl font-bold mt-1">{rows.filter((r) => r.firstIn).length}</div>
        </div>
        <div className="bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
          <div className="text-slate-500">Total Working</div>
          <div className="text-xl font-bold mt-1">{formatMinutesAsHm(totalWorkingMin)}</div>
        </div>
        <div className="bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
          <div className="text-slate-500">Late Days</div>
          <div className="text-xl font-bold text-amber-600 mt-1">{lateDays}</div>
        </div>
        <div className="bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
          <div className="text-slate-500">Extra Break / OT</div>
          <div className="text-sm font-bold mt-1.5">
            <span className="text-rose-600">{formatMinutesAsHm(extraBreakMin)}</span>
            <span className="text-slate-400 mx-1">/</span>
            <span className="text-emerald-600">{formatMinutesAsHm(extraMin)}</span>
          </div>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs whitespace-nowrap">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="py-3 px-4 font-semibold">Date</th>
                <th className="py-3 px-3 font-semibold">IN</th>
                <th className="py-3 px-3 font-semibold">Break</th>
                <th className="py-3 px-3 font-semibold">OUT</th>
                <th className="py-3 px-3 font-semibold">Working Hrs</th>
                <th className="py-3 px-3 font-semibold">Late</th>
                <th className="py-3 px-3 font-semibold">OT</th>
                <th className="py-3 px-4 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr><td colSpan={8} className="py-8 text-center text-slate-400">Loading attendance...</td></tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-400">
                    <Clock className="w-6 h-6 mx-auto mb-2 opacity-40" />
                    No punches recorded for {period}.
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.workDate}>
                    <td className="py-2.5 px-4 font-mono">{r.workDate}</td>
                    <td className="py-2.5 px-3 font-mono">{formatIstTime(r.firstIn)}</td>
                    <td className="py-2.5 px-3 font-mono">{formatMinutesAsHm(r.totalBreakMinutes)}</td>
                    <td className="py-2.5 px-3 font-mono">{formatIstTime(r.lastOut)}</td>
                    <td className="py-2.5 px-3 font-mono font-semibold">{formatMinutesAsHm(r.netWorkingMinutes)}</td>
                    <td className="py-2.5 px-3 font-mono text-amber-600">{r.lateMinutes > 0 ? `${Math.round(r.lateMinutes)}m` : '—'}</td>
                    <td className="py-2.5 px-3 font-mono text-emerald-600">{r.extraMinutes > 0 ? formatMinutesAsHm(r.extraMinutes) : '—'}</td>
                    <td className="py-2.5 px-4">{r.missingPunchOut ? 'MISSING OUT' : r.status}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
