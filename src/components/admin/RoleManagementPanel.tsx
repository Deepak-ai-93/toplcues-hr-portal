import { Plus, UserPlus } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { UserRoleEntry } from '../../types';
import { deleteUserRole, listUserRoles, upsertUserRole } from '../../lib/api';
import { logAuditEvent } from '../../lib/auditLogger';
import { useAuth } from '../../lib/authContext';

const PROTECTED_SUPER_ADMIN_EMAILS = ['ceo@topclues.in'];

export const RoleManagementPanel: React.FC = () => {
  const { userProfile, role } = useAuth();
  const isSuperAdmin = role === 'SUPER_ADMIN';

  const [userRoles, setUserRoles] = useState<UserRoleEntry[]>([]);
  const [newRoleEmail, setNewRoleEmail] = useState('');
  const [newRoleType, setNewRoleType] = useState<'HR' | 'SUPER_ADMIN' | 'WORKTIME'>('HR');
  const [editingRoleEmail, setEditingRoleEmail] = useState<string | null>(null);
  const [editingRoleValue, setEditingRoleValue] = useState<'HR' | 'SUPER_ADMIN' | 'WORKTIME'>('HR');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoadError(null);
    listUserRoles()
      .then((entries) => {
        if (active) setUserRoles(entries);
      })
      .catch((err) => {
        if (active) {
          setUserRoles([]);
          setLoadError(err instanceof Error ? err.message : 'Failed to load user roles.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const currentUserEmail = userProfile?.email?.trim().toLowerCase() || '';
  const normalizedNewRoleEmail = newRoleEmail.trim().toLowerCase();
  const existingRoleForInput = userRoles.find(
    (entry) => entry.email.trim().toLowerCase() === normalizedNewRoleEmail
  );

  function isProtectedSuperAdmin(email: string): boolean {
    return PROTECTED_SUPER_ADMIN_EMAILS.includes(email.trim().toLowerCase());
  }

  function countSuperAdmins(): number {
    return userRoles.filter((entry) => entry.role === 'SUPER_ADMIN').length;
  }

  function startRoleEdit(entry: UserRoleEntry) {
    setEditingRoleEmail(entry.email.trim().toLowerCase());
    setEditingRoleValue(entry.role);
  }

  function cancelRoleEdit() {
    setEditingRoleEmail(null);
  }

  async function handleGrantUserRole() {
    if (!isSuperAdmin) return;
    const email = newRoleEmail.trim().toLowerCase();
    if (!email || !email.includes('@')) {
      alert('Enter a valid email address.');
      return;
    }

    if (email === currentUserEmail) {
      alert('You cannot change your own role.');
      return;
    }

    const existing = userRoles.find((entry) => entry.email.trim().toLowerCase() === email);

    if (isProtectedSuperAdmin(email) && newRoleType !== 'SUPER_ADMIN') {
      alert('This owner account must remain Super Admin.');
      return;
    }
    if (existing?.role === 'SUPER_ADMIN' && newRoleType !== 'SUPER_ADMIN' && countSuperAdmins() <= 1) {
      alert('Cannot demote the last Super Admin.');
      return;
    }
    if (existing?.role === newRoleType) {
      setNewRoleEmail('');
      return;
    }
    if (newRoleType === 'SUPER_ADMIN' && existing?.role !== 'SUPER_ADMIN') {
      if (!window.confirm(`Grant SUPER_ADMIN access to ${email}? This gives full control.`)) return;
    }

    setSaving(true);
    try {
      await upsertUserRole({ email, role: newRoleType, grantedBy: userProfile?.email });
      await logAuditEvent({
        actorUid: userProfile?.uid || 'SUPER_ADMIN',
        actorEmail: userProfile?.email || 'ceo@topclues.in',
        actorRole: 'SUPER_ADMIN',
        action: existing ? 'UPDATE_USER_ROLE' : 'UPSERT_USER_ROLE',
        entityType: 'SETTINGS',
        entityId: email,
        details: { email, previousRole: existing?.role ?? null, newRole: newRoleType },
      });
      setNewRoleEmail('');
      setEditingRoleEmail(null);
      setUserRoles(await listUserRoles());
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Could not update the role.');
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdateUserRole(entry: UserRoleEntry) {
    if (!isSuperAdmin) return;
    const email = entry.email.trim().toLowerCase();
    const nextRole = editingRoleValue;

    if (email === currentUserEmail) {
      alert('You cannot change your own role.');
      return;
    }
    if (isProtectedSuperAdmin(email) && nextRole !== 'SUPER_ADMIN') {
      alert('This owner account must remain Super Admin.');
      return;
    }
    if (entry.role === nextRole) {
      setEditingRoleEmail(null);
      return;
    }
    if (entry.role === 'SUPER_ADMIN' && nextRole !== 'SUPER_ADMIN' && countSuperAdmins() <= 1) {
      alert('Cannot demote the last Super Admin.');
      return;
    }
    if (!window.confirm(`Change ${entry.email} from ${entry.role} to ${nextRole}?`)) return;

    try {
      await upsertUserRole({ email, role: nextRole, grantedBy: userProfile?.email });
      await logAuditEvent({
        actorUid: userProfile?.uid || 'SUPER_ADMIN',
        actorEmail: userProfile?.email || 'ceo@topclues.in',
        actorRole: 'SUPER_ADMIN',
        action: 'UPDATE_USER_ROLE',
        entityType: 'SETTINGS',
        entityId: email,
        details: { email, previousRole: entry.role, newRole: nextRole },
      });
      setUserRoles(await listUserRoles());
      setEditingRoleEmail(null);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Could not update the role.');
    }
  }

  async function handleRevokeUserRole(entry: UserRoleEntry) {
    if (!isSuperAdmin) return;
    const email = entry.email.trim().toLowerCase();

    if (email === currentUserEmail) return;
    if (isProtectedSuperAdmin(email)) {
      alert('This owner account cannot be revoked.');
      return;
    }
    if (entry.role === 'SUPER_ADMIN' && countSuperAdmins() <= 1) {
      alert('Cannot remove the last Super Admin.');
      return;
    }
    if (!window.confirm(`Remove ${entry.role} access for ${entry.email}?`)) return;

    try {
      await deleteUserRole(entry.email);
      await logAuditEvent({
        actorUid: userProfile?.uid || 'SUPER_ADMIN',
        actorEmail: userProfile?.email || 'ceo@topclues.in',
        actorRole: 'SUPER_ADMIN',
        action: 'REMOVE_USER_ROLE',
        entityType: 'SETTINGS',
        entityId: entry.email,
        details: { email: entry.email, removedRole: entry.role },
      });
      setUserRoles(await listUserRoles());
      if (editingRoleEmail === email) setEditingRoleEmail(null);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Could not revoke the role.');
    }
  }

  return (
    <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
      <div className="flex items-center gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
        <UserPlus className="w-4 h-4 text-indigo-600" />
        <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
          Admin &amp; HR Role Management
        </h2>
      </div>

      {isSuperAdmin && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input
            type="email"
            placeholder="corporate.email@topclues.in"
            value={newRoleEmail}
            onChange={(e) => setNewRoleEmail(e.target.value)}
            className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
          />
          <select
            value={newRoleType}
            onChange={(e) => setNewRoleType(e.target.value as 'HR' | 'SUPER_ADMIN')}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
          >
            <option value="HR">HR</option>
            <option value="SUPER_ADMIN">SUPER_ADMIN</option>
          </select>
          <button
            type="button"
            onClick={handleGrantUserRole}
            disabled={saving || !normalizedNewRoleEmail.includes('@')}
            className="flex items-center gap-1 px-3 py-1.5 font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving...' : existingRoleForInput ? 'Update' : 'Grant'}</span>
          </button>
        </div>
      )}

      {loadError && (
        <div className="p-2.5 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
          {loadError}
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="text-[11px] text-slate-500 border-b border-slate-100 dark:border-slate-800">
            <tr>
              <th className="py-2 pr-3 font-semibold">Email</th>
              <th className="py-2 px-3 font-semibold">Role</th>
              <th className="py-2 pl-3 font-semibold text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {loading ? (
              <tr>
                <td colSpan={3} className="py-6 text-center text-slate-400">
                  Loading role assignments...
                </td>
              </tr>
            ) : userRoles.length === 0 ? (
              <tr>
                <td colSpan={3} className="py-6 text-center text-slate-400">
                  No role assignments yet.
                </td>
              </tr>
            ) : (
              userRoles.map((entry) => {
                const email = entry.email.trim().toLowerCase();
                const isSelf = email === currentUserEmail;
                const isProtected = isProtectedSuperAdmin(email);
                const isEditing = editingRoleEmail === email;

                return (
                  <tr key={entry.email}>
                    <td className="py-2 pr-3 font-mono text-[11px]">{entry.email}</td>
                    <td className="py-2 px-3">
                      {isSuperAdmin && isEditing ? (
                        <select
                          value={editingRoleValue}
                          onChange={(e) =>
                            setEditingRoleValue(e.target.value as 'HR' | 'SUPER_ADMIN')
                          }
                          className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px]"
                        >
                          <option value="HR">HR</option>
                          <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                        </select>
                      ) : (
                        <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-slate-100 dark:bg-slate-800">
                          {entry.role}
                        </span>
                      )}
                    </td>
                    <td className="py-2 pl-3 text-right">
                      {!isSuperAdmin ? (
                        <span className="text-[11px] text-slate-400">—</span>
                      ) : isSelf ? (
                        <span className="text-[11px] text-slate-400">You</span>
                      ) : isProtected ? (
                        <span className="text-[11px] text-amber-600 dark:text-amber-400">
                          Protected
                        </span>
                      ) : isEditing ? (
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            disabled={saving}
                            onClick={async () => {
                              setSaving(true);
                              try {
                                await handleUpdateUserRole(entry);
                              } finally {
                                setSaving(false);
                              }
                            }}
                            className="text-emerald-600 hover:underline text-[11px] font-semibold disabled:opacity-50"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={cancelRoleEdit}
                            className="text-slate-500 hover:underline text-[11px]"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center justify-end gap-3">
                          <button
                            type="button"
                            onClick={() => startRoleEdit(entry)}
                            className="text-indigo-600 hover:underline text-[11px] font-semibold"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={async () => {
                              setSaving(true);
                              try {
                                await handleRevokeUserRole(entry);
                              } finally {
                                setSaving(false);
                              }
                            }}
                            className="text-red-600 hover:underline text-[11px] disabled:opacity-50"
                          >
                            Revoke
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <p className="text-[11px] text-slate-400 dark:text-slate-500">
        Owner accounts are protected. You cannot change your own role. Use Edit to update an
        existing assignment, or Revoke to remove access.
      </p>
    </div>
  );
};
