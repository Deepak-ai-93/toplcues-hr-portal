/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Building2, Check, Lock, Pencil, Plus, Trash2, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import {
  getConfiguredDepartments,
  renameStaffDepartment,
  saveConfiguredDepartments,
} from '../../lib/api';
import { logAuditEvent } from '../../lib/auditLogger';
import { useAuth } from '../../lib/authContext';

interface DepartmentManagementPanelProps {
  onDepartmentsChanged?: (departments: string[]) => void;
}

export const DepartmentManagementPanel: React.FC<DepartmentManagementPanelProps> = ({
  onDepartmentsChanged,
}) => {
  const { userProfile, role } = useAuth();
  const isSuperAdmin = role === 'SUPER_ADMIN' || role === 'HR';

  const [departments, setDepartments] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [newDepartment, setNewDepartment] = useState('');
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editingValue, setEditingValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getConfiguredDepartments()
      .then((list) => {
        if (active) setDepartments(list);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load departments.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function persistDepartments(
    nextList: string[],
    auditAction: string,
    auditDetails: Record<string, unknown>,
    successMsg: string
  ) {
    setError(null);
    setFeedback(null);
    setSaving(true);
    try {
      const actorEmail = userProfile?.email || 'ceo@topclues.in';
      await saveConfiguredDepartments(nextList, actorEmail);
      await logAuditEvent({
        actorUid: userProfile?.uid || 'SUPER_ADMIN',
        actorEmail,
        actorRole: role || 'SUPER_ADMIN',
        action: auditAction,
        entityType: 'SETTINGS',
        entityId: 'departments',
        details: auditDetails,
      });
      setDepartments(nextList);
      onDepartmentsChanged?.(nextList);
      setFeedback(successMsg);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save departments.');
    } finally {
      setSaving(false);
    }
  }

  async function handleAddDepartment(e: React.FormEvent) {
    e.preventDefault();
    if (!isSuperAdmin) return;
    const trimmed = newDepartment.trim();
    if (!trimmed) {
      setError('Enter a department name.');
      return;
    }
    if (departments.some((d) => d.toLowerCase() === trimmed.toLowerCase())) {
      setError(`Department "${trimmed}" already exists.`);
      return;
    }

    const nextList = [...departments, trimmed];
    await persistDepartments(
      nextList,
      'ADD_DEPARTMENT',
      { department: trimmed },
      `Added department "${trimmed}".`
    );
    setNewDepartment('');
  }

  async function handleSaveEdit(index: number) {
    if (!isSuperAdmin) return;
    const oldName = departments[index];
    const trimmed = editingValue.trim();
    if (!trimmed) {
      setError('Department name cannot be empty.');
      return;
    }
    if (oldName === trimmed) {
      setEditingIndex(null);
      setEditingValue('');
      return;
    }
    if (departments.some((d, i) => i !== index && d.toLowerCase() === trimmed.toLowerCase())) {
      setError(`Department "${trimmed}" already exists.`);
      return;
    }

    const nextList = departments.map((d, i) => (i === index ? trimmed : d));
    let updatedStaffCount = 0;
    try {
      updatedStaffCount = await renameStaffDepartment(oldName, trimmed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update staff records for renamed department.');
      return;
    }

    await persistDepartments(
      nextList,
      'RENAME_DEPARTMENT',
      { oldName, newName: trimmed, updatedStaffCount },
      updatedStaffCount > 0
        ? `Renamed "${oldName}" to "${trimmed}" and updated ${updatedStaffCount} staff record(s).`
        : `Renamed "${oldName}" to "${trimmed}".`
    );
    setEditingIndex(null);
    setEditingValue('');
  }

  async function handleDelete(index: number) {
    if (!isSuperAdmin) return;
    if (departments.length <= 1) {
      setError('At least one department must remain.');
      return;
    }
    const target = departments[index];
    if (!window.confirm(`Remove department "${target}" from the selection list?`)) {
      return;
    }
    const nextList = departments.filter((_, i) => i !== index);
    await persistDepartments(
      nextList,
      'DELETE_DEPARTMENT',
      { department: target },
      `Removed department "${target}".`
    );
  }

  return (
    <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <Building2 className="w-4 h-4 text-indigo-600" />
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Department Management
            </h2>
            <p className="text-[11px] text-slate-500">
              Add, rename (e.g. Web Developer), or remove departments shown in Staff Directory.
            </p>
          </div>
        </div>
        {!isSuperAdmin && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-medium text-slate-500">
            <Lock className="w-3 h-3" /> Super Admin Only
          </span>
        )}
      </div>

      {error && (
        <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {feedback && (
        <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-700 dark:text-emerald-300">
          {feedback}
        </div>
      )}

      {isSuperAdmin && (
        <form onSubmit={handleAddDepartment} className="flex items-center gap-2">
          <input
            type="text"
            placeholder="Add department (e.g. Web Developer)"
            value={newDepartment}
            onChange={(e) => setNewDepartment(e.target.value)}
            disabled={saving}
            className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
          />
          <button
            type="submit"
            disabled={saving || !newDepartment.trim()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add</span>
          </button>
        </form>
      )}

      {loading ? (
        <div className="py-4 text-center text-xs text-slate-400">Loading departments...</div>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          {departments.map((dept, index) => (
            <div
              key={`${dept}-${index}`}
              className="flex items-center justify-between gap-2 px-3 py-2 text-xs bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/40"
            >
              {editingIndex === index ? (
                <div className="flex-1 flex items-center gap-2">
                  <input
                    type="text"
                    value={editingValue}
                    onChange={(e) => setEditingValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleSaveEdit(index);
                      } else if (e.key === 'Escape') {
                        setEditingIndex(null);
                        setEditingValue('');
                      }
                    }}
                    autoFocus
                    disabled={saving}
                    className="flex-1 px-2.5 py-1 rounded border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={() => handleSaveEdit(index)}
                    disabled={saving}
                    title="Save"
                    className="p-1 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950 rounded"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingIndex(null);
                      setEditingValue('');
                    }}
                    disabled={saving}
                    title="Cancel"
                    className="p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <>
                  <span className="font-medium text-slate-800 dark:text-slate-200">{dept}</span>
                  {isSuperAdmin && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingIndex(index);
                          setEditingValue(dept);
                          setError(null);
                          setFeedback(null);
                        }}
                        disabled={saving}
                        title="Edit department name"
                        className="p-1 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 rounded"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(index)}
                        disabled={saving || departments.length <= 1}
                        title="Delete department"
                        className="p-1 text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/50 rounded disabled:opacity-40"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
