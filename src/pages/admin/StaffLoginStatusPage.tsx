/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  CheckCircle2,
  Clock,
  Download,
  RefreshCw,
  Search,
  UserCheck,
  Users,
  UserX
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { StaffAvatar } from '../../components/staff/StaffAvatar';
import { listProfiles, listStaff } from '../../lib/api';
import { subscribeToStaffLoginStatus } from '../../lib/notificationService';
import { formatKolkataDateTime } from '../../lib/payrollCalculator';
import { buildStaffLoginRows, StaffLoginRow } from '../../lib/staffLoginUtils';
import type { StaffProfile, UserProfile } from '../../types';

type LoginFilterTab = 'ALL' | 'ALL_ACTIVE' | 'LOGGED_IN' | 'NOT_LOGGED_IN' | 'INACTIVE';

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

function formatRelativeTime(isoString?: string): string {
  if (!isoString) return 'Never';
  const ts = new Date(isoString).getTime();
  if (Number.isNaN(ts)) return 'Unknown';
  const diffMs = Date.now() - ts;
  if (diffMs < 60_000) return 'Just now';
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  return `${months}mo ago`;
}

function escapeCsvCell(value: string): string {
  const safe = value.replace(/"/g, '""');
  return `"${safe}"`;
}

export const StaffLoginStatusPage: React.FC = () => {
  const [staffList, setStaffList] = useState<StaffProfile[]>([]);
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [filterTab, setFilterTab] = useState<LoginFilterTab>('ALL_ACTIVE');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [departmentFilter, setDepartmentFilter] = useState<string>('ALL');
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(null);
  const [, setClockTick] = useState<number>(0);

  async function loadData(options?: { silent?: boolean }) {
    if (!options?.silent) {
      setLoading(true);
    }
    setError(null);
    try {
      const [loadedStaff, loadedProfiles] = await Promise.all([
        listStaff(),
        listProfiles(),
      ]);
      setStaffList(loadedStaff);
      setProfiles(loadedProfiles);
      setLastUpdatedAt(new Date());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load staff login status');
    } finally {
      if (!options?.silent) {
        setLoading(false);
      }
    }
  }

  useEffect(() => {
    void loadData();

    const unsubscribe = subscribeToStaffLoginStatus(() => {
      void loadData({ silent: true });
    });

    const intervalId = window.setInterval(() => {
      setClockTick((t) => t + 1);
    }, 30_000);

    return () => {
      unsubscribe();
      window.clearInterval(intervalId);
    };
  }, []);

  const rows: StaffLoginRow[] = useMemo(
    () => buildStaffLoginRows(staffList, profiles),
    [staffList, profiles]
  );

  const activeRows = useMemo(
    () => rows.filter((r) => r.staff.status === 'Active'),
    [rows]
  );
  const inactiveRows = useMemo(
    () => rows.filter((r) => r.staff.status !== 'Active'),
    [rows]
  );
  const activeLoggedInRows = useMemo(
    () => activeRows.filter((r) => r.hasLoggedIn),
    [activeRows]
  );
  const activeNotLoggedInRows = useMemo(
    () => activeRows.filter((r) => !r.hasLoggedIn),
    [activeRows]
  );
  const allNotLoggedInRows = useMemo(
    () => rows.filter((r) => !r.hasLoggedIn),
    [rows]
  );
  const recent7DaysCount = useMemo(() => {
    const cutoff = Date.now() - SEVEN_DAYS_MS;
    return activeLoggedInRows.filter((r) => r.lastLoginMs >= cutoff).length;
  }, [activeLoggedInRows]);

  const loginAdoptionPct = activeRows.length > 0
    ? Math.round((activeLoggedInRows.length / activeRows.length) * 100)
    : 0;

  const departments = useMemo(() => {
    const set = new Set<string>();
    staffList.forEach((s) => {
      if (s.department) set.add(s.department);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [staffList]);

  const filteredRows = useMemo(() => {
    const base =
      filterTab === 'ALL'
        ? rows
        : filterTab === 'ALL_ACTIVE'
        ? activeRows
        : filterTab === 'LOGGED_IN'
        ? activeLoggedInRows
        : filterTab === 'NOT_LOGGED_IN'
        ? allNotLoggedInRows
        : inactiveRows;

    const query = searchTerm.trim().toLowerCase();

    return base
      .filter((row) => {
        if (departmentFilter !== 'ALL' && row.staff.department !== departmentFilter) {
          return false;
        }
        if (!query) return true;
        return (
          (row.staff.fullName || '').toLowerCase().includes(query) ||
          (row.staff.employeeCode || '').toLowerCase().includes(query) ||
          (row.staff.googleEmail || '').toLowerCase().includes(query) ||
          (row.staff.mobile || '').toLowerCase().includes(query) ||
          (row.staff.bankName || '').toLowerCase().includes(query) ||
          (row.staff.ifsc || '').toLowerCase().includes(query) ||
          (row.staff.accountNumberMasked || '').toLowerCase().includes(query) ||
          (row.staff.department || '').toLowerCase().includes(query) ||
          (row.staff.designation || '').toLowerCase().includes(query)
        );
      })
      .sort((a, b) => {
        if (a.hasLoggedIn !== b.hasLoggedIn) {
          return a.hasLoggedIn ? 1 : -1;
        }
        if (a.hasLoggedIn && b.hasLoggedIn) {
          return b.lastLoginMs - a.lastLoginMs;
        }
        return (a.staff.fullName || '').localeCompare(b.staff.fullName || '');
      });
  }, [
    filterTab,
    rows,
    activeRows,
    activeLoggedInRows,
    allNotLoggedInRows,
    inactiveRows,
    departmentFilter,
    searchTerm,
  ]);

  function handleExportCsv() {
    const headers = [
      'Employee Code',
      'Full Name',
      'Department',
      'Designation',
      'Staff Status',
      'Mobile Number',
      'Login Email',
      'Bank Name',
      'Account Holder',
      'Account Number (Masked)',
      'IFSC Code',
      'Bank Verification',
      'System Login Status',
      'First Login (IST)',
      'Last Login (IST)',
    ];

    const csvLines = [
      headers.map(escapeCsvCell).join(','),
      ...filteredRows.map((row) =>
        [
          row.staff.employeeCode || '',
          row.staff.fullName || '',
          row.staff.department || '',
          row.staff.designation || '',
          row.staff.status || '',
          row.staff.mobile || '',
          row.staff.googleEmail || '',
          row.staff.bankName || '',
          row.staff.accountHolderName || '',
          row.staff.accountNumberMasked || '',
          row.staff.ifsc || '',
          row.staff.bankVerificationStatus || '',
          row.hasLoggedIn ? 'Login Success' : 'Pending Login',
          row.profile?.createdAt ? formatKolkataDateTime(row.profile.createdAt) : 'Never',
          row.profile?.lastLoginAt ? formatKolkataDateTime(row.profile.lastLoginAt) : 'Never',
        ]
          .map(escapeCsvCell)
          .join(',')
      ),
    ];

    const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `staff-login-status-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-slate-200 dark:border-slate-800">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Staff System Login Status
            </h1>
            <span className="px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 inline-flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              LIVE
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Track which staff members have signed into the HR portal and who has not logged in yet.
            {lastUpdatedAt && (
              <span className="ml-2 text-slate-400">
                · Updated {formatKolkataDateTime(lastUpdatedAt.toISOString())}
              </span>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={handleExportCsv}
            disabled={loading || filteredRows.length === 0}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
          <button
            onClick={() => void loadData()}
            disabled={loading}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 rounded-lg hover:bg-slate-800 dark:hover:bg-slate-200 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => setFilterTab('ALL_ACTIVE')}
          className="text-left bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors cursor-pointer"
        >
          <div className="text-[11px] font-medium text-slate-500 flex items-center justify-between">
            <span>Total Active Staff</span>
            <Users className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-2 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 tabular-nums">
            {activeRows.length}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            {inactiveRows.length} inactive / left excluded
          </div>
        </button>

        <button
          type="button"
          onClick={() => setFilterTab('LOGGED_IN')}
          className="text-left bg-white dark:bg-slate-900 p-4 rounded-xl border border-emerald-200/80 dark:border-emerald-800/50 shadow-xs hover:border-emerald-400 dark:hover:border-emerald-600 transition-colors cursor-pointer"
        >
          <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 flex items-center justify-between">
            <span>Logged In</span>
            <UserCheck className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold tracking-tight text-emerald-600 dark:text-emerald-400 tabular-nums">
              {activeLoggedInRows.length}
            </span>
            <span className="text-xs font-semibold text-emerald-600/80 dark:text-emerald-400/80 tabular-nums">
              ({loginAdoptionPct}%)
            </span>
          </div>
          <div className="mt-2 w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-emerald-500 rounded-full transition-all duration-300"
              style={{ width: `${loginAdoptionPct}%` }}
            />
          </div>
        </button>

        <button
          type="button"
          onClick={() => setFilterTab('NOT_LOGGED_IN')}
          className="text-left bg-white dark:bg-slate-900 p-4 rounded-xl border border-amber-200/80 dark:border-amber-800/50 shadow-xs hover:border-amber-400 dark:hover:border-amber-600 transition-colors cursor-pointer"
        >
          <div className="text-[11px] font-medium text-amber-700 dark:text-amber-400 flex items-center justify-between">
            <span>Not Logged In Yet</span>
            <UserX className="w-4 h-4 text-amber-500" />
          </div>
          <div className="mt-2 text-2xl font-bold tracking-tight text-amber-600 dark:text-amber-400 tabular-nums">
            {activeNotLoggedInRows.length}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            Active staff with zero portal logins
          </div>
        </button>

        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
          <div className="text-[11px] font-medium text-slate-500 flex items-center justify-between">
            <span>Active in Last 7 Days</span>
            <Clock className="w-4 h-4 text-indigo-500" />
          </div>
          <div className="mt-2 text-2xl font-bold tracking-tight text-indigo-600 dark:text-indigo-400 tabular-nums">
            {recent7DaysCount}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            Recently signed in staff
          </div>
        </div>
      </div>

      {/* Side-by-Side Proper Lists: Logged In vs Not Logged In */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Logged In List */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-emerald-200/80 dark:border-emerald-800/50 shadow-xs overflow-hidden">
          <div className="px-4 py-3 border-b border-emerald-100 dark:border-emerald-900/40 bg-emerald-50/60 dark:bg-emerald-950/20 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <h2 className="text-xs font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                Logged In Employees
              </h2>
            </div>
            <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-emerald-600 text-white tabular-nums">
              {activeLoggedInRows.length}
            </span>
          </div>
          <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {loading ? (
              <div className="p-4 text-xs text-slate-500 text-center">Loading...</div>
            ) : activeLoggedInRows.length === 0 ? (
              <div className="p-4 text-xs text-slate-500 text-center">No active staff have logged in yet.</div>
            ) : (
              [...activeLoggedInRows]
                .sort((a, b) => b.lastLoginMs - a.lastLoginMs)
                .map(({ staff, profile }, idx) => (
                  <div key={staff.id} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-5 text-[11px] font-mono text-slate-400 tabular-nums shrink-0">
                        {idx + 1}.
                      </span>
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {staff.fullName}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          <span className="font-mono">{staff.employeeCode}</span>
                          {staff.department ? ` · ${staff.department}` : ''}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 truncate">
                          {staff.googleEmail}
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                        {formatRelativeTime(profile?.lastLoginAt)}
                      </span>
                    </div>
                  </div>
                ))
            )}
          </div>
        </div>

        {/* Not Logged In List */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-amber-200/80 dark:border-amber-800/50 shadow-xs overflow-hidden">
          <div className="px-4 py-3 border-b border-amber-100 dark:border-amber-900/40 bg-amber-50/60 dark:bg-amber-950/20 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <UserX className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <h2 className="text-xs font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                Not Logged In Employees
              </h2>
            </div>
            <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-amber-600 text-white tabular-nums">
              {allNotLoggedInRows.length}
            </span>
          </div>
          <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {loading ? (
              <div className="p-4 text-xs text-slate-500 text-center">Loading...</div>
            ) : allNotLoggedInRows.length === 0 ? (
              <div className="p-4 text-xs text-emerald-600 dark:text-emerald-400 text-center font-medium">
                All staff have logged in!
              </div>
            ) : (
              [...allNotLoggedInRows]
                .sort((a, b) => {
                  if ((a.staff.status === 'Active') !== (b.staff.status === 'Active')) {
                    return a.staff.status === 'Active' ? -1 : 1;
                  }
                  return (a.staff.fullName || '').localeCompare(b.staff.fullName || '');
                })
                .map(({ staff }, idx) => (
                  <div key={staff.id} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-5 text-[11px] font-mono text-slate-400 tabular-nums shrink-0">
                        {idx + 1}.
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {staff.fullName}
                          </span>
                          {staff.status !== 'Active' && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 shrink-0">
                              {staff.status}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          <span className="font-mono">{staff.employeeCode}</span>
                          {staff.department ? ` · ${staff.department}` : ''}
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0 font-mono text-[11px] text-slate-500 truncate max-w-[170px]">
                      {staff.googleEmail}
                    </div>
                  </div>
                ))
            )}
          </div>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'ALL', label: `All Staff (${rows.length})` },
              { id: 'ALL_ACTIVE', label: `All Active (${activeRows.length})` },
              { id: 'NOT_LOGGED_IN', label: `Pending Login (${allNotLoggedInRows.length})` },
              { id: 'LOGGED_IN', label: `Login Success (${activeLoggedInRows.length})` },
              { id: 'INACTIVE', label: `Inactive / Left (${inactiveRows.length})` },
            ] as { id: LoginFilterTab; label: string }[]
          ).map((tab) => {
            const active = filterTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setFilterTab(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search by name, code, mobile, email, bank, IFSC, department..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
            />
          </div>

          <select
            value={departmentFilter}
            onChange={(e) => setDepartmentFilter(e.target.value)}
            className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-medium"
          >
            <option value="ALL">All Departments</option>
            {departments.map((dept) => (
              <option key={dept} value={dept}>
                {dept}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Staff Login Table */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4">Staff Member</th>
                <th className="py-3 px-4">Department</th>
                <th className="py-3 px-4">Mobile &amp; Email</th>
                <th className="py-3 px-4">Bank Details</th>
                <th className="py-3 px-4">Login Status</th>
                <th className="py-3 px-4">First Login</th>
                <th className="py-3 px-4">Last Login</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    Loading staff login status...
                  </td>
                </tr>
              ) : filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    No staff records match the current filter.
                  </td>
                </tr>
              ) : (
                filteredRows.map(({ staff, profile, hasLoggedIn }) => (
                  <tr
                    key={staff.id}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-3">
                        <StaffAvatar
                          staff={staff}
                          photoUrlOverride={profile?.photoURL}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {staff.fullName}
                          </div>
                          <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                            <span className="font-mono">{staff.employeeCode}</span>
                            {staff.status !== 'Active' && (
                              <span className="px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 text-[10px] font-medium">
                                {staff.status}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-800 dark:text-slate-200">
                        {staff.department || '—'}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {staff.designation || '—'}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-800 dark:text-slate-200">
                        {staff.mobile || 'No mobile'}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {staff.googleEmail}
                      </div>
                    </td>
                    <td className="py-3 px-4 min-w-[190px]">
                      {staff.bankName || staff.accountNumberMasked || staff.ifsc ? (
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-medium text-slate-800 dark:text-slate-200">
                              {staff.bankName || '—'}
                            </span>
                            <span
                              className={`text-[10px] px-1.5 py-0.2 rounded font-medium ${
                                staff.bankVerificationStatus === 'Verified'
                                  ? 'text-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 dark:text-emerald-300'
                                  : 'text-amber-700 bg-amber-50 dark:bg-amber-950/40 dark:text-amber-300'
                              }`}
                            >
                              {staff.bankVerificationStatus || 'Pending'}
                            </span>
                          </div>
                          <div className="text-[11px] font-mono text-slate-600 dark:text-slate-300">
                            {staff.accountNumberMasked || '—'}
                            {staff.ifsc ? ` · ${staff.ifsc}` : ''}
                          </div>
                          {staff.accountHolderName && (
                            <div className="text-[11px] text-slate-400 truncate max-w-[200px]">
                              {staff.accountHolderName}
                              {staff.accountType ? ` (${staff.accountType})` : ''}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400">Not configured</span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      {hasLoggedIn ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60">
                          <CheckCircle2 className="w-3 h-3" />
                          Login Success
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60">
                          <UserX className="w-3 h-3" />
                          Pending Login
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-300 tabular-nums">
                      {profile?.createdAt ? formatKolkataDateTime(profile.createdAt) : '—'}
                    </td>
                    <td className="py-3 px-4">
                      {profile?.lastLoginAt ? (
                        <div>
                          <div className="text-slate-800 dark:text-slate-200 font-medium tabular-nums">
                            {formatKolkataDateTime(profile.lastLoginAt)}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {formatRelativeTime(profile.lastLoginAt)}
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400">Never</span>
                      )}
                    </td>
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
