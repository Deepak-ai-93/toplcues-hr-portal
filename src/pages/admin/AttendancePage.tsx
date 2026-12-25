/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  Coffee,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  RefreshCw,
  ScanFace,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import {
  getAttendanceSelfieSignedUrl,
  getMonthlyAttendanceSummary,
  hrAdjustAttendancePunch,
  listAttendanceDailyRecords,
  listAttendancePunches,
  listLeaveRequests,
  listStaff,
  listStaffFaceProfiles,
  syncAttendanceToDraftPayroll,
} from '../../lib/api';
import { formatIstTime, formatMinutesAsHm, getTodayIstDate } from '../../lib/attendanceCalculator';
import { useAuth } from '../../lib/authContext';
import type {
  AttendanceDailyRecord,
  AttendancePunch,
  AttendancePunchType,
  LeaveRequest,
  MonthlyAttendanceSummaryRow,
  StaffFaceProfile,
  StaffProfile,
} from '../../types';

interface AttendancePageProps {
  onOpenWorkTime?: () => void;
}

const STATUS_BADGE: Record<string, string> = {
  PRESENT: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
  LATE: 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
  ON_BREAK: 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300',
  FLAGGED: 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300',
  LEAVE: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300',
  ABSENT: 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400',
  HALF_DAY: 'bg-purple-50 text-purple-700 dark:bg-purple-950/40 dark:text-purple-300',
};

export const AttendancePage: React.FC<AttendancePageProps> = ({ onOpenWorkTime }) => {
  const { role } = useAuth();
  const isMgmt = role === 'SUPER_ADMIN' || role === 'HR';

  const [view, setView] = useState<'daily' | 'monthly'>('daily');
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayIstDate());
  const [selectedPeriod, setSelectedPeriod] = useState<string>(() => getTodayIstDate().slice(0, 7));

  const [staffList, setStaffList] = useState<StaffProfile[]>([]);
  const [faceProfiles, setFaceProfiles] = useState<StaffFaceProfile[]>([]);
  const [dailyRecords, setDailyRecords] = useState<AttendanceDailyRecord[]>([]);
  const [dailyPunches, setDailyPunches] = useState<AttendancePunch[]>([]);
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [monthlyRows, setMonthlyRows] = useState<MonthlyAttendanceSummaryRow[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Sync to payroll modal options
  const [includeOtSync, setIncludeOtSync] = useState<boolean>(false);
  const [syncing, setSyncing] = useState<boolean>(false);

  // Audit Selfie Modal
  const [auditTarget, setAuditTarget] = useState<{
    staff: StaffProfile;
    punches: AttendancePunch[];
    refUrl: string | null;
    punchUrls: Record<string, string | null>;
  } | null>(null);

  // Manual Adjustment Modal
  const [adjustTarget, setAdjustTarget] = useState<{
    staff: StaffProfile;
    punchType: AttendancePunchType;
    time: string;
    reason: string;
  } | null>(null);
  const [savingAdjust, setSavingAdjust] = useState(false);

  async function loadDailyData(dateStr: string) {
    setLoading(true);
    try {
      const [staff, fps, recs, punches, leaveRows] = await Promise.all([
        listStaff(),
        listStaffFaceProfiles().catch(() => [] as StaffFaceProfile[]),
        listAttendanceDailyRecords({ workDate: dateStr }).catch(() => [] as AttendanceDailyRecord[]),
        listAttendancePunches({ workDate: dateStr }).catch(() => [] as AttendancePunch[]),
        listLeaveRequests().catch(() => [] as LeaveRequest[]),
      ]);
      setStaffList(staff.filter((s) => s.status === 'Active'));
      setFaceProfiles(fps);
      setDailyRecords(recs);
      setDailyPunches(punches);
      setLeaves(leaveRows);
    } finally {
      setLoading(false);
    }
  }

  async function loadMonthlyData(periodId: string) {
    setLoading(true);
    try {
      const rows = await getMonthlyAttendanceSummary(periodId);
      setMonthlyRows(rows);
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to load monthly summary.' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (view === 'daily') void loadDailyData(selectedDate);
    else void loadMonthlyData(selectedPeriod);
  }, [view, selectedDate, selectedPeriod]);

  const dailyByStaff = useMemo(
    () => new Map(dailyRecords.map((d) => [d.staffId, d])),
    [dailyRecords]
  );
  const faceByStaff = useMemo(
    () => new Map(faceProfiles.map((f) => [f.staffId, f])),
    [faceProfiles]
  );
  const approvedLeaveStaffIds = useMemo(() => {
    const set = new Set<string>();
    for (const l of leaves) {
      if (l.status !== 'APPROVED') continue;
      if (l.startDate <= selectedDate && selectedDate <= l.endDate) set.add(l.staffId);
    }
    return set;
  }, [leaves, selectedDate]);

  const stats = useMemo(() => {
    let present = 0;
    let late = 0;
    let onBreak = 0;
    let flagged = 0;
    let missingOut = 0;
    let onLeave = 0;
    let notPunched = 0;

    for (const s of staffList) {
      const d = dailyByStaff.get(s.id);
      if (d?.firstIn) {
        present++;
        if (d.isLate) late++;
        if (d.status === 'ON_BREAK') onBreak++;
        if (d.flaggedCount > 0) flagged++;
        if (d.missingPunchOut) missingOut++;
      } else if (approvedLeaveStaffIds.has(s.id)) {
        onLeave++;
      } else {
        notPunched++;
      }
    }
    return { present, late, onBreak, flagged, missingOut, onLeave, notPunched };
  }, [approvedLeaveStaffIds, dailyByStaff, staffList]);

  async function openAuditModal(staff: StaffProfile) {
    const staffPunches = dailyPunches.filter((p) => p.staffId === staff.id);
    const refPath = faceByStaff.get(staff.id)?.referencePhotoPath;
    const refUrl = refPath ? await getAttendanceSelfieSignedUrl(refPath) : null;
    const punchUrls: Record<string, string | null> = {};
    await Promise.all(
      staffPunches.map(async (p) => {
        if (p.selfiePath) punchUrls[p.id] = await getAttendanceSelfieSignedUrl(p.selfiePath);
      })
    );
    setAuditTarget({ staff, punches: staffPunches, refUrl, punchUrls });
  }

  async function handleSaveAdjust(e: React.FormEvent) {
    e.preventDefault();
    if (!adjustTarget || !adjustTarget.reason.trim()) return;
    setSavingAdjust(true);
    try {
      const punchedAtIso = new Date(`${selectedDate}T${adjustTarget.time}:00+05:30`).toISOString();
      await hrAdjustAttendancePunch({
        staffId: adjustTarget.staff.id,
        workDate: selectedDate,
        punchType: adjustTarget.punchType,
        punchedAtIso,
        reason: adjustTarget.reason.trim(),
      });
      setAdjustTarget(null);
      setBanner({ type: 'ok', text: `Manual ${adjustTarget.punchType} punch added & audited.` });
      await loadDailyData(selectedDate);
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Adjustment failed.' });
    } finally {
      setSavingAdjust(false);
    }
  }

  async function handleSyncPayroll() {
    if (!isMgmt) return;
    const ok = window.confirm(
      `Sync ${selectedPeriod} WorkTime attendance into Draft Payroll?\n\nUpdates: Late Count, Extra Break Hours, Early Leave Hours${
        includeOtSync ? ', and Extra/OT Hours' : ''
      }.\nManual claims (Extra Hours Claim, Outdoor Claim, Night Stay) are NOT touched.`
    );
    if (!ok) return;
    setSyncing(true);
    setBanner(null);
    try {
      const res = await syncAttendanceToDraftPayroll(selectedPeriod, includeOtSync);
      setBanner({
        type: 'ok',
        text: `Synced ${res.updatedRecords} staff attendance record(s) into ${res.periodId} draft payroll.`,
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Sync failed.' });
    } finally {
      setSyncing(false);
    }
  }

  function handleExportMonthlyCsv() {
    if (monthlyRows.length === 0) return;
    const header =
      'Employee Code,Full Name,Department,Present Days,Late Count,Extra Break Hrs,Early Leave Hrs,OT Hrs,Working Hrs,Flagged,Missing Out';
    const lines = monthlyRows.map(
      (r) =>
        `"${r.employeeCode}","${r.fullName}","${r.department}",${r.presentDays},${r.lateCount},${r.extraBreakHours},${r.earlyLeaveHours},${r.extraHours},${r.totalWorkingHours},${r.flaggedCount},${r.missingPunchOutCount}`
    );
    const blob = new Blob([`${header}\n${lines.join('\n')}`], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `Topclues_WorkTime_${selectedPeriod}.csv`;
    a.click();
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <ScanFace className="w-5 h-5 text-indigo-600" />
            Attendance &amp; Punches (Topclues WorkTime)
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Live face-scan attendance board, selfie audits, manual adjustments, and one-click payroll sync.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenWorkTime && (
            <button
              type="button"
              onClick={onOpenWorkTime}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Open WorkTime Camera
            </button>
          )}
          <button
            type="button"
            onClick={() => (view === 'daily' ? void loadDailyData(selectedDate) : void loadMonthlyData(selectedPeriod))}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={`p-3 rounded-lg border text-xs flex items-center justify-between ${
            banner.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-950/40 dark:border-emerald-900 dark:text-emerald-300'
              : 'bg-rose-50 border-rose-200 text-rose-700 dark:bg-rose-950/40 dark:border-rose-900 dark:text-rose-300'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="opacity-70 hover:opacity-100">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* View toggle & Date/Month picker */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => setView('daily')}
            className={`px-3 py-1.5 rounded-lg font-semibold ${
              view === 'daily'
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
            }`}
          >
            Daily Live Board
          </button>
          <button
            type="button"
            onClick={() => setView('monthly')}
            className={`px-3 py-1.5 rounded-lg font-semibold ${
              view === 'monthly'
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
            }`}
          >
            Monthly Summary &amp; Payroll Sync
          </button>
        </div>

        {view === 'daily' ? (
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value || getTodayIstDate())}
            className="text-xs px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
          />
        ) : (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <input
              type="month"
              value={selectedPeriod}
              onChange={(e) => setSelectedPeriod(e.target.value || getTodayIstDate().slice(0, 7))}
              className="text-xs px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
            <label className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={includeOtSync}
                onChange={(e) => setIncludeOtSync(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600"
              />
              Include OT hrs
            </label>
            <button
              type="button"
              disabled={syncing}
              onClick={() => void handleSyncPayroll()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {syncing ? 'Syncing...' : 'Sync to Draft Payroll'}
            </button>
            <button
              type="button"
              onClick={handleExportMonthlyCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
            >
              <Download className="w-3.5 h-3.5" />
              CSV
            </button>
          </div>
        )}
      </div>

      {view === 'daily' ? (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
            {[
              { label: 'Present', val: stats.present, color: 'text-emerald-600', icon: CheckCircle2 },
              { label: 'Late', val: stats.late, color: 'text-amber-600', icon: Clock },
              { label: 'On Break', val: stats.onBreak, color: 'text-sky-600', icon: Coffee },
              { label: 'On Leave', val: stats.onLeave, color: 'text-indigo-600', icon: Calendar },
              { label: 'Not Punched', val: stats.notPunched, color: 'text-slate-600', icon: AlertTriangle },
              { label: 'Flagged / PIN', val: stats.flagged, color: 'text-rose-600', icon: AlertTriangle },
            ].map((card) => (
              <div
                key={card.label}
                className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-3"
              >
                <div className="flex items-center justify-between text-slate-500">
                  <span>{card.label}</span>
                  <card.icon className={`w-3.5 h-3.5 ${card.color}`} />
                </div>
                <div className={`text-xl font-bold tabular-nums mt-1 ${card.color}`}>{card.val}</div>
              </div>
            ))}
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs whitespace-nowrap">
                <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Employee</th>
                    <th className="py-3 px-3 font-semibold">Status</th>
                    <th className="py-3 px-3 font-semibold">First IN</th>
                    <th className="py-3 px-3 font-semibold">Break</th>
                    <th className="py-3 px-3 font-semibold">Extra Break</th>
                    <th className="py-3 px-3 font-semibold">Last OUT</th>
                    <th className="py-3 px-3 font-semibold">Working Hrs</th>
                    <th className="py-3 px-3 font-semibold">Late</th>
                    <th className="py-3 px-3 font-semibold">OT</th>
                    <th className="py-3 px-4 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {loading ? (
                    <tr>
                      <td colSpan={10} className="py-8 text-center text-slate-400">Loading attendance...</td>
                    </tr>
                  ) : staffList.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-8 text-center text-slate-400">No active staff.</td>
                    </tr>
                  ) : (
                    staffList.map((s) => {
                      const d = dailyByStaff.get(s.id);
                      const isOnLeave = !d?.firstIn && approvedLeaveStaffIds.has(s.id);
                      const status = d?.firstIn ? d.status : isOnLeave ? 'LEAVE' : 'ABSENT';
                      return (
                        <tr key={s.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                          <td className="py-2.5 px-4">
                            <div className="font-semibold text-slate-900 dark:text-slate-100">{s.fullName}</div>
                            <div className="text-[10px] text-slate-400 font-mono">
                              {s.employeeCode} · {faceByStaff.has(s.id) ? 'Face ✓' : 'Not enrolled'}
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${STATUS_BADGE[status]}`}>
                              {d?.missingPunchOut ? 'MISSING OUT' : status}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 font-mono">{formatIstTime(d?.firstIn)}</td>
                          <td className="py-2.5 px-3 font-mono">{d ? formatMinutesAsHm(d.totalBreakMinutes) : '—'}</td>
                          <td className="py-2.5 px-3 font-mono text-rose-600">
                            {d && d.extraBreakMinutes > 0 ? formatMinutesAsHm(d.extraBreakMinutes) : '—'}
                          </td>
                          <td className="py-2.5 px-3 font-mono">{formatIstTime(d?.lastOut)}</td>
                          <td className="py-2.5 px-3 font-mono font-semibold">
                            {d && d.netWorkingMinutes > 0 ? formatMinutesAsHm(d.netWorkingMinutes) : '—'}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-amber-600">
                            {d && d.lateMinutes > 0 ? `${Math.round(d.lateMinutes)}m` : '—'}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-emerald-600">
                            {d && d.extraMinutes > 0 ? formatMinutesAsHm(d.extraMinutes) : '—'}
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void openAuditModal(s)}
                                title="View punches & selfies"
                                className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 hover:text-slate-900"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setAdjustTarget({ staff: s, punchType: 'OUT', time: '18:00', reason: '' })
                                }
                                title="Manual punch adjustment"
                                className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 hover:text-indigo-600"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs whitespace-nowrap">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="py-3 px-4 font-semibold">Employee</th>
                  <th className="py-3 px-3 font-semibold text-right">Present Days</th>
                  <th className="py-3 px-3 font-semibold text-right">Late Count</th>
                  <th className="py-3 px-3 font-semibold text-right">Extra Break Hrs</th>
                  <th className="py-3 px-3 font-semibold text-right">Early Leave Hrs</th>
                  <th className="py-3 px-3 font-semibold text-right">OT Hrs</th>
                  <th className="py-3 px-3 font-semibold text-right">Total Working Hrs</th>
                  <th className="py-3 px-3 font-semibold text-right">Flagged</th>
                  <th className="py-3 px-4 font-semibold text-right">Missing OUT</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {loading ? (
                  <tr><td colSpan={9} className="py-8 text-center text-slate-400">Loading summary...</td></tr>
                ) : monthlyRows.length === 0 ? (
                  <tr><td colSpan={9} className="py-8 text-center text-slate-400">No records for {selectedPeriod}.</td></tr>
                ) : (
                  monthlyRows.map((r) => (
                    <tr key={r.staffId}>
                      <td className="py-2.5 px-4">
                        <div className="font-semibold">{r.fullName}</div>
                        <div className="text-[10px] text-slate-400 font-mono">{r.employeeCode} · {r.department}</div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono">{r.presentDays}</td>
                      <td className="py-2.5 px-3 text-right font-mono text-amber-600">{r.lateCount}</td>
                      <td className="py-2.5 px-3 text-right font-mono text-rose-600">{r.extraBreakHours}</td>
                      <td className="py-2.5 px-3 text-right font-mono text-rose-600">{r.earlyLeaveHours}</td>
                      <td className="py-2.5 px-3 text-right font-mono text-emerald-600">{r.extraHours}</td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold">{r.totalWorkingHours}</td>
                      <td className="py-2.5 px-3 text-right font-mono">{r.flaggedCount}</td>
                      <td className="py-2.5 px-4 text-right font-mono">{r.missingPunchOutCount}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Side-by-side Selfie Audit Modal */}
      {auditTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xl p-5 space-y-4 text-xs max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-sm font-bold">{auditTarget.staff.fullName} — {selectedDate}</h3>
                <p className="text-[11px] text-slate-500">Punch timeline &amp; selfie comparison</p>
              </div>
              <button type="button" onClick={() => setAuditTarget(null)} className="p-1"><X className="w-4 h-4" /></button>
            </div>
            {auditTarget.refUrl && (
              <div>
                <div className="font-semibold mb-1 text-slate-600 dark:text-slate-400">Reference Enrollment Photo</div>
                <img src={auditTarget.refUrl} alt="Reference" className="w-36 h-28 object-cover rounded-lg border border-slate-200 dark:border-slate-700" />
              </div>
            )}
            {auditTarget.punches.length === 0 ? (
              <div className="py-6 text-center text-slate-400">No punches recorded on {selectedDate}.</div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {auditTarget.punches.map((p) => (
                  <div key={p.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-bold">{p.punchType} · {formatIstTime(p.punchedAt)}</span>
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                        p.trustStatus === 'FLAGGED' ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'
                      }`}>
                        {p.verificationMethod}
                      </span>
                    </div>
                    {auditTarget.punchUrls[p.id] && (
                      <img src={auditTarget.punchUrls[p.id]!} alt={p.punchType} className="w-full h-36 object-cover rounded-lg" />
                    )}
                    {p.flagReason && <div className="text-[11px] text-rose-600">{p.flagReason}</div>}
                    {p.note && <div className="text-[11px] text-slate-500">{p.note}</div>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Manual Punch Adjustment Modal */}
      {adjustTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xl p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">Manual Punch — {adjustTarget.staff.fullName}</h3>
              <button type="button" onClick={() => setAdjustTarget(null)} className="p-1"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleSaveAdjust} className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-medium mb-1">Punch Type</label>
                  <select
                    value={adjustTarget.punchType}
                    onChange={(e) =>
                      setAdjustTarget({ ...adjustTarget, punchType: e.target.value as AttendancePunchType })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    <option value="IN">IN</option>
                    <option value="BREAK_START">BREAK_START</option>
                    <option value="BREAK_END">BREAK_END</option>
                    <option value="OUT">OUT</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">IST Time ({selectedDate})</label>
                  <input
                    type="time"
                    required
                    value={adjustTarget.time}
                    onChange={(e) => setAdjustTarget({ ...adjustTarget, time: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium mb-1">Mandatory Audit Reason *</label>
                <textarea
                  rows={2}
                  required
                  value={adjustTarget.reason}
                  onChange={(e) => setAdjustTarget({ ...adjustTarget, reason: e.target.value })}
                  placeholder="e.g. Forgot to punch out / power cut..."
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setAdjustTarget(null)} className="px-3 py-1.5 rounded-lg text-slate-600">Cancel</button>
                <button type="submit" disabled={savingAdjust} className="px-3.5 py-1.5 rounded-lg bg-indigo-600 text-white font-semibold disabled:opacity-50">
                  {savingAdjust ? 'Saving...' : 'Save Adjustment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
