/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  Ban,
  Briefcase,
  Clock,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { listStaff, setStaffOutsourcing } from '../../lib/api';
import { formatIndianCurrency } from '../../lib/payrollCalculator';
import type { StaffProfile } from '../../types';

export const OutsourcingPage: React.FC = () => {
  const [staffList, setStaffList] = useState<StaffProfile[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'Active' | 'Inactive' | 'Left'>('ALL');
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Add / Edit modal
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [editingStaff, setEditingStaff] = useState<StaffProfile | null>(null);
  const [selectedStaffId, setSelectedStaffId] = useState<string>('');
  const [hourlyRateInput, setHourlyRateInput] = useState<string>('');
  const [notesInput, setNotesInput] = useState<string>('');
  const [saving, setSaving] = useState<boolean>(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    void loadStaff();
  }, []);

  async function loadStaff() {
    setLoading(true);
    try {
      const rows = await listStaff();
      setStaffList(rows);
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to load staff list.',
      });
    } finally {
      setLoading(false);
    }
  }

  const outsourcedStaff = useMemo(
    () => staffList.filter((s) => s.isOutsourced).sort((a, b) => a.fullName.localeCompare(b.fullName)),
    [staffList]
  );

  const eligibleToAdd = useMemo(
    () =>
      staffList
        .filter((s) => !s.isOutsourced && s.status === 'Active')
        .sort((a, b) => a.fullName.localeCompare(b.fullName)),
    [staffList]
  );

  const filteredOutsourced = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return outsourcedStaff.filter((s) => {
      const matchesStatus = statusFilter === 'ALL' || s.status === statusFilter;
      const matchesSearch =
        !q ||
        `${s.fullName} ${s.employeeCode} ${s.department} ${s.designation} ${s.outsourcingNotes || ''}`
          .toLowerCase()
          .includes(q);
      return matchesStatus && matchesSearch;
    });
  }, [outsourcedStaff, searchTerm, statusFilter]);

  const activeOutsourcedCount = outsourcedStaff.filter((s) => s.status === 'Active').length;
  const hourlyConfiguredCount = outsourcedStaff.filter((s) => (s.hourlyRate ?? 0) > 0).length;

  function openAddModal() {
    setEditingStaff(null);
    setSelectedStaffId(eligibleToAdd[0]?.id || '');
    setHourlyRateInput('');
    setNotesInput('Outsourced (work-hours basis) — point system not applicable');
    setIsModalOpen(true);
  }

  function openEditModal(member: StaffProfile) {
    setEditingStaff(member);
    setSelectedStaffId(member.id);
    setHourlyRateInput(member.hourlyRate ? String(member.hourlyRate) : '');
    setNotesInput(member.outsourcingNotes || '');
    setIsModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const targetId = editingStaff ? editingStaff.id : selectedStaffId;
    if (!targetId) return;

    const trimmedRate = hourlyRateInput.trim();
    const parsedRate = trimmedRate === '' ? null : Number(trimmedRate);
    if (parsedRate !== null && (!Number.isFinite(parsedRate) || parsedRate < 0)) {
      setBanner({ type: 'error', text: 'Please enter a valid non-negative hourly rate.' });
      return;
    }

    setSaving(true);
    setBanner(null);
    try {
      const updated = await setStaffOutsourcing({
        staffId: targetId,
        isOutsourced: true,
        hourlyRate: parsedRate,
        notes: notesInput.trim() || null,
      });
      setStaffList((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      setIsModalOpen(false);
      setBanner({
        type: 'success',
        text: editingStaff
          ? `Updated outsourcing details for ${updated.fullName}.`
          : `${updated.fullName} moved to Outsourcing (work-hours basis). Point system is now disabled for this staff member.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save outsourcing details.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleRemoveFromOutsourcing(member: StaffProfile) {
    if (
      !window.confirm(
        `Remove ${member.fullName} from Outsourcing?\n\nThey will return to standard staff and the point system will apply again.`
      )
    ) {
      return;
    }

    setBusyId(member.id);
    setBanner(null);
    try {
      const updated = await setStaffOutsourcing({
        staffId: member.id,
        isOutsourced: false,
      });
      setStaffList((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      setBanner({
        type: 'success',
        text: `${updated.fullName} removed from Outsourcing. Standard point system applies again.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update staff outsourcing status.',
      });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Outsourcing Staff
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Staff working on a work-hours outsourcing basis. The performance point system is automatically excluded for everyone listed here.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadStaff()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          <button
            type="button"
            onClick={openAddModal}
            disabled={eligibleToAdd.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Outsourced Staff
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={`p-3 rounded-xl border text-xs font-medium ${
            banner.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
              : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
          }`}
        >
          {banner.text}
        </div>
      )}

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <Briefcase className="w-3.5 h-3.5 text-indigo-500" /> Total Outsourced
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums">{outsourcedStaff.length}</div>
        </div>
        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <UserCheck className="w-3.5 h-3.5 text-emerald-500" /> Active Outsourced
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums">{activeOutsourcedCount}</div>
        </div>
        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-sky-500" /> Hourly Rate Set
          </div>
          <div className="mt-1 text-2xl font-bold tabular-nums">{hourlyConfiguredCount}</div>
        </div>
        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <Ban className="w-3.5 h-3.5 text-amber-500" /> Point System
          </div>
          <div className="mt-1 text-sm font-bold text-amber-700 dark:text-amber-300">
            Not Applicable
          </div>
          <div className="text-[10px] text-slate-400">Auto-excluded on leave, payroll &amp; manual points</div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search outsourced staff by name, code, department, or note..."
            className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
          />
        </div>
        <select
          aria-label="Filter outsourced staff by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'Active' | 'Inactive' | 'Left')}
          className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium"
        >
          <option value="ALL">All Statuses ({outsourcedStaff.length})</option>
          <option value="Active">Active</option>
          <option value="Left">Left</option>
          <option value="Inactive">Inactive</option>
        </select>
      </div>

      {/* Table */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs whitespace-nowrap">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-3 px-4 font-semibold">Employee</th>
                <th className="py-3 px-4 font-semibold">Department / Role</th>
                <th className="py-3 px-4 font-semibold">Work Basis</th>
                <th className="py-3 px-4 font-semibold text-right">Hourly Rate</th>
                <th className="py-3 px-4 font-semibold">Point System</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold">Notes</th>
                <th className="py-3 px-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400">
                    Loading outsourcing staff...
                  </td>
                </tr>
              ) : filteredOutsourced.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400">
                    {outsourcedStaff.length === 0
                      ? 'No outsourced staff configured yet.'
                      : 'No outsourced staff match the current filter.'}
                  </td>
                </tr>
              ) : (
                filteredOutsourced.map((member) => (
                  <tr key={member.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {member.fullName}
                      </div>
                      <div className="text-[11px] font-mono text-slate-400">
                        {member.employeeCode}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-slate-800 dark:text-slate-200">{member.department}</div>
                      <div className="text-[11px] text-slate-400">{member.designation}</div>
                    </td>
                    <td className="py-3 px-4">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300">
                        <Clock className="w-3 h-3" />
                        Work Hours Basis
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {member.hourlyRate && member.hourlyRate > 0
                        ? `${formatIndianCurrency(member.hourlyRate)}/hr`
                        : '—'}
                    </td>
                    <td className="py-3 px-4">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                        <Ban className="w-3 h-3" />
                        Excluded (N/A)
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          member.status === 'Active'
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                            : member.status === 'Left'
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                            : 'bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                        }`}
                      >
                        {member.status}
                      </span>
                    </td>
                    <td
                      className="py-3 px-4 text-[11px] text-slate-500 max-w-[220px] truncate"
                      title={member.outsourcingNotes || ''}
                    >
                      {member.outsourcingNotes || '—'}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditModal(member)}
                          disabled={busyId === member.id}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium text-indigo-700 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/40 dark:text-indigo-300 disabled:opacity-50"
                        >
                          <Pencil className="w-3 h-3" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRemoveFromOutsourcing(member)}
                          disabled={busyId === member.id}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium text-rose-600 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:text-rose-300 disabled:opacity-50"
                        >
                          <Trash2 className="w-3 h-3" />
                          Remove
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {editingStaff ? `Edit Outsourcing — ${editingStaff.fullName}` : 'Add Outsourced Staff'}
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-4 space-y-3 text-xs">
              {!editingStaff && (
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Staff Member *
                  </label>
                  <select
                    required
                    value={selectedStaffId}
                    onChange={(e) => setSelectedStaffId(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    {eligibleToAdd.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.fullName} ({s.employeeCode}) — {s.department}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Hourly Rate (₹/hr, optional)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={hourlyRateInput}
                  onChange={(e) => setHourlyRateInput(e.target.value)}
                  placeholder="e.g. 250"
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Work-Hours / Agreement Notes
                </label>
                <textarea
                  rows={2}
                  value={notesInput}
                  onChange={(e) => setNotesInput(e.target.value)}
                  placeholder="e.g. Outsourced (work-hours basis) — point system not applicable"
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>

              <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-[11px] text-amber-800 dark:text-amber-300">
                Saving will exclude this staff member from all automatic &amp; manual performance points and remove any existing point entries.
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-3 py-1.5 rounded-lg font-medium text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-3.5 py-1.5 rounded-lg font-semibold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {saving ? 'Saving...' : editingStaff ? 'Save Changes' : 'Add to Outsourcing'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
