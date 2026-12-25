/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ExternalLink, ScanFace, ShieldCheck } from 'lucide-react';
import React, { useState } from 'react';
import { grantWorkTimeDeviceRole } from '../../lib/api';
import type { CompanySettings } from '../../types';

interface WorkTimeSettingsPanelProps {
  settings: CompanySettings;
  onChange: (next: CompanySettings) => void;
  isSuperAdmin: boolean;
}

export const WorkTimeSettingsPanel: React.FC<WorkTimeSettingsPanelProps> = ({
  settings,
  onChange,
  isSuperAdmin,
}) => {
  const [deviceEmail, setDeviceEmail] = useState('');
  const [grantStatus, setGrantStatus] = useState<string | null>(null);
  const [granting, setGranting] = useState(false);

  async function handleGrantDeviceRole(e: React.FormEvent) {
    e.preventDefault();
    if (!deviceEmail.trim()) return;
    setGranting(true);
    setGrantStatus(null);
    try {
      await grantWorkTimeDeviceRole(deviceEmail.trim());
      setGrantStatus(`Granted WORKTIME device role to ${deviceEmail.trim().toLowerCase()}.`);
      setDeviceEmail('');
    } catch (err) {
      setGrantStatus(err instanceof Error ? err.message : 'Failed to grant role.');
    } finally {
      setGranting(false);
    }
  }

  return (
    <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <ScanFace className="w-4 h-4 text-indigo-600" />
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Topclues WorkTime (Face-Scan Attendance)
            </h2>
            <p className="text-[11px] text-slate-500">
              Android &amp; iOS PWA settings — click Save Settings above to persist changes.
            </p>
          </div>
        </div>
        <a
          href="/worktime"
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-indigo-50 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300 hover:bg-indigo-100"
        >
          <ExternalLink className="w-3 h-3" />
          Open /worktime
        </a>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            disabled={!isSuperAdmin}
            checked={settings.worktimeEnabled ?? true}
            onChange={(e) => onChange({ ...settings, worktimeEnabled: e.target.checked })}
            className="rounded border-slate-300 text-indigo-600"
          />
          <span className="font-medium">Enable Topclues WorkTime</span>
        </label>

        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            disabled={!isSuperAdmin}
            checked={settings.worktimePinFallbackEnabled ?? true}
            onChange={(e) => onChange({ ...settings, worktimePinFallbackEnabled: e.target.checked })}
            className="rounded border-slate-300 text-indigo-600"
          />
          <span className="font-medium">Allow 4-Digit PIN Fallback</span>
        </label>

        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            disabled={!isSuperAdmin}
            checked={settings.requireOtApprovalFromWorktime ?? true}
            onChange={(e) => onChange({ ...settings, requireOtApprovalFromWorktime: e.target.checked })}
            className="rounded border-slate-300 text-indigo-600"
          />
          <span className="font-medium">Require OT Approval Before Sync</span>
        </label>

        <div>
          <label className="block text-slate-500 mb-1">
            Face Match Threshold ({settings.faceMatchThreshold ?? 0.48})
          </label>
          <input
            type="range"
            min="0.35"
            max="0.60"
            step="0.01"
            disabled={!isSuperAdmin}
            value={settings.faceMatchThreshold ?? 0.48}
            onChange={(e) => onChange({ ...settings, faceMatchThreshold: Number(e.target.value) })}
            className="w-full"
          />
          <div className="text-[10px] text-slate-400">Lower = stricter · Higher = easier match</div>
        </div>

        <div>
          <label className="block text-slate-500 mb-1">Auto-Reset Seconds</label>
          <input
            type="number"
            min="2"
            max="10"
            disabled={!isSuperAdmin}
            value={settings.worktimeAutoResetSeconds ?? 3}
            onChange={(e) =>
              onChange({ ...settings, worktimeAutoResetSeconds: Math.max(2, Number(e.target.value) || 3) })
            }
            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
          />
        </div>

        <div>
          <label className="block text-slate-500 mb-1">Selfie Retention (Days)</label>
          <input
            type="number"
            min="15"
            max="365"
            disabled={!isSuperAdmin}
            value={settings.worktimeSelfieRetentionDays ?? 90}
            onChange={(e) =>
              onChange({ ...settings, worktimeSelfieRetentionDays: Math.max(15, Number(e.target.value) || 90) })
            }
            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
          />
        </div>
      </div>

      {isSuperAdmin && (
        <form onSubmit={handleGrantDeviceRole} className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2 text-xs">
          <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
          <input
            type="email"
            value={deviceEmail}
            onChange={(e) => setDeviceEmail(e.target.value)}
            placeholder="Dedicated device email (e.g. worktime@topclues.in)"
            className="flex-1 min-w-[220px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
          />
          <button
            type="submit"
            disabled={granting || !deviceEmail.trim()}
            className="px-3 py-1.5 rounded-lg font-semibold bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 disabled:opacity-50"
          >
            {granting ? 'Granting...' : 'Grant WORKTIME Role'}
          </button>
          {grantStatus && <span className="w-full text-[11px] text-emerald-600">{grantStatus}</span>}
        </form>
      )}
    </div>
  );
};
