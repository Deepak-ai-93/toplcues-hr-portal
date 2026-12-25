/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  Building2,
  CheckCircle,
  Clock,
  Globe,
  History,
  Lock,
  Mail,
  RotateCcw,
  Save,
  Shield,
  Sliders,
  Trash2,
  Upload
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import {
  CompanySettings,
  PayrollRateHistoryEntry,
  PayrollRuleConfig,
} from '../../types';
import {
  getCompanySettings,
  getPayrollRules,
  insertPayrollRateHistory,
  listPayrollRateHistory,
  notifyAllActiveUsers,
  recalculateOpenPayrollPeriods,
  saveCompanySettings,
  savePayrollRules,
} from '../../lib/api';
import { DepartmentManagementPanel } from '../../components/admin/DepartmentManagementPanel';
import { RoleManagementPanel } from '../../components/admin/RoleManagementPanel';
import { WorkTimeSettingsPanel } from '../../components/attendance/WorkTimeSettingsPanel';
import { logAuditEvent } from '../../lib/auditLogger';
import { DEFAULT_PAYROLL_RULES, formatKolkataDateTime } from '../../lib/payrollCalculator';
import { DEFAULT_COMPANY_SETTINGS } from '../../lib/seedData';
import { useAuth } from '../../lib/authContext';

const PNG_MAGIC_BYTES = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

async function hasPngMagicBytes(file: File): Promise<boolean> {
  const header = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  if (header.length < 8) return false;
  return PNG_MAGIC_BYTES.every((byte, idx) => header[idx] === byte);
}

const TRACKED_RULE_KEYS: Array<keyof PayrollRuleConfig> = [
  'clAllowedPerMonth',
  'elAllowedWithinCL',
  'excessELMultiplier',
  'lateAllowedGrace',
  'latesPerDeductionBlock',
  'latePenaltyDaysPerPair',
  'extraBreakRatePerHour',
  'earlyLeaveRatePerHour',
  'extraHoursRatePerHour',
  'holidayWorkingDayMultiplier',
  'outdoorWorkRatePerDay',
  'outstationNightStayRate',
  'holidayHourlyRate',
];

export const CompanySettingsPage: React.FC = () => {
  const { userProfile, role } = useAuth();
  const isSuperAdmin = role === 'SUPER_ADMIN' || role === 'HR';

  const [settings, setSettings] = useState<CompanySettings>(DEFAULT_COMPANY_SETTINGS);
  const [savedSettings, setSavedSettings] = useState<CompanySettings>(DEFAULT_COMPANY_SETTINGS);
  const [rules, setRules] = useState<PayrollRuleConfig>(DEFAULT_PAYROLL_RULES);
  const [savedRules, setSavedRules] = useState<PayrollRuleConfig>(DEFAULT_PAYROLL_RULES);
  const [rateHistory, setRateHistory] = useState<PayrollRateHistoryEntry[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [statusBanner, setStatusBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const signatureInputRef = useRef<HTMLInputElement>(null);

  function safeNonNeg(raw: string, min = 0): number {
    if (raw.trim() === '') return 0;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? Math.max(min, parsed) : min;
  }

  async function handleSignatureUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const maxBytes = Math.max(64 * 1024, Number(settings.signatureMaxBytes) || 1024 * 1024);
    if (file.type !== 'image/png' || !(await hasPngMagicBytes(file))) {
      alert('Invalid file. Please upload a genuine PNG image.');
      return;
    }
    if (file.size > maxBytes) {
      alert(`Signature PNG must be ${(maxBytes / 1024).toFixed(0)} KB or smaller.`);
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      setSettings((prev) => ({
        ...prev,
        authorizedSignatorySignatureUrl: typeof reader.result === 'string' ? reader.result : '',
      }));
    };
    reader.onerror = () => alert('Could not read the selected file.');
    reader.readAsDataURL(file);
  }

  useEffect(() => {
    loadSettings();
  }, []);

  async function loadSettings() {
    setLoading(true);
    try {
      const [loadedSettings, loadedRules, loadedHistory] = await Promise.all([
        getCompanySettings(),
        getPayrollRules(DEFAULT_PAYROLL_RULES.id),
        listPayrollRateHistory().catch(() => []),
      ]);
      if (loadedSettings) {
        setSettings(loadedSettings);
        setSavedSettings(loadedSettings);
      }
      if (loadedRules) {
        setRules(loadedRules);
        setSavedRules(loadedRules);
      }
      setRateHistory(loadedHistory);
    } catch (err) {
      console.warn('Error loading company settings:', err);
      setStatusBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to load company settings. Please refresh before saving.',
      });
    } finally {
      setLoading(false);
    }
  }

  function handleCancelChanges() {
    setSettings(savedSettings);
    setRules(savedRules);
    setStatusBanner({ type: 'success', text: 'Unsaved changes discarded.' });
    setTimeout(() => setStatusBanner(null), 3000);
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!isSuperAdmin) {
      alert('Only HR or Super Admin can update company settings or payroll rules.');
      return;
    }

    const actor = userProfile?.email || 'ceo@topclues.in';
    const updatedRules: PayrollRuleConfig = {
      ...rules,
      clAllowedPerMonth: Math.max(0, Number(rules.clAllowedPerMonth) || 0),
      elAllowedWithinCL: Math.max(0, Number(rules.elAllowedWithinCL) || 0),
      excessELMultiplier: Math.max(0, Number(rules.excessELMultiplier) || 0),
      lateAllowedGrace: Math.max(0, Number(rules.lateAllowedGrace) || 0),
      latesPerDeductionBlock: Math.max(1, Number(rules.latesPerDeductionBlock) || 1),
      latePenaltyDaysPerPair: Math.max(0, Number(rules.latePenaltyDaysPerPair) || 0),
      extraBreakRatePerHour: Math.max(0, Number(rules.extraBreakRatePerHour) || 0),
      earlyLeaveRatePerHour: Math.max(0, Number(rules.earlyLeaveRatePerHour) || 0),
      extraHoursRatePerHour: Math.max(0, Number(rules.extraHoursRatePerHour) || 0),
      holidayWorkingDayMultiplier: Math.max(0, Number(rules.holidayWorkingDayMultiplier) || 0),
      outdoorWorkRatePerDay: Math.max(0, Number(rules.outdoorWorkRatePerDay) || 0),
      outstationNightStayRate: Math.max(0, Number(rules.outstationNightStayRate) || 0),
      holidayHourlyRate: Math.max(0, Number(rules.holidayHourlyRate) || 0),
      updatedBy: actor,
      updatedAt: new Date().toISOString(),
    };

    const ruleDiffs = TRACKED_RULE_KEYS.filter(
      (key) => String(savedRules[key] ?? '') !== String(updatedRules[key] ?? '')
    ).map((key) => ({
      settingKey: String(key),
      previousValue: String(savedRules[key] ?? ''),
      newValue: String(updatedRules[key] ?? ''),
      updatedBy: actor,
    }));

    if (
      ruleDiffs.length > 0 &&
      !window.confirm(
        `You are modifying ${ruleDiffs.length} payroll calculation rule(s). Open Draft/Calculated periods will be recalculated automatically. Continue?`
      )
    ) {
      return;
    }

    setSaving(true);
    setStatusBanner(null);

    try {
      const now = new Date().toISOString();
      const normalizedRules: PayrollRuleConfig = {
        ...updatedRules,
        latesPerDeductionBlock: Math.max(1, updatedRules.latesPerDeductionBlock || 1),
      };
      const updatedSettings: CompanySettings = {
        ...settings,
        signatureMaxBytes: Math.max(64 * 1024, settings.signatureMaxBytes || 1024 * 1024),
        updatedBy: actor,
        updatedAt: now,
      };

      await saveCompanySettings(updatedSettings);
      await savePayrollRules(normalizedRules);
      await insertPayrollRateHistory(ruleDiffs);
      const recalculatedCount = await recalculateOpenPayrollPeriods(normalizedRules);

      setSettings(updatedSettings);
      setSavedSettings(updatedSettings);
      setRules(normalizedRules);
      setSavedRules(normalizedRules);
      setRateHistory(await listPayrollRateHistory().catch(() => rateHistory));

      await logAuditEvent({
        actorUid: userProfile?.uid || role || 'HR',
        actorEmail: actor,
        actorRole: role || 'HR',
        action: 'UPDATE_COMPANY_SETTINGS_AND_RULES',
        entityType: 'SETTINGS',
        entityId: 'main',
        details: {
          companyName: updatedSettings.companyName,
          authorizedSignatory: updatedSettings.authorizedSignatoryName,
          clAllowedPerMonth: updatedRules.clAllowedPerMonth,
          elAllowedWithinCL: updatedRules.elAllowedWithinCL,
          earlyLeaveRate: updatedRules.earlyLeaveRatePerHour,
          extraBreakRate: updatedRules.extraBreakRatePerHour,
          recalculatedOpenPeriods: recalculatedCount,
        },
      });

      try {
        const diffSummary =
          ruleDiffs.length > 0
            ? `${ruleDiffs.length} payroll rule(s) updated: ${ruleDiffs.map((d) => `${d.settingKey} (${d.previousValue} -> ${d.newValue})`).join(', ')}.`
            : 'Company settings & HR configuration have been updated.';
        await notifyAllActiveUsers({
          type: 'RULES_UPDATED',
          entityType: 'SETTINGS',
          entityId: 'main',
          title: ruleDiffs.length > 0 ? 'Payroll & HR Rules Updated' : 'Company Settings Updated',
          message: diffSummary,
        });
      } catch (notifyErr) {
        console.warn('Failed to broadcast settings/rules notification:', notifyErr);
      }

      setStatusBanner({
        type: 'success',
        text:
          recalculatedCount > 0
            ? `Settings and calculation rules saved. Recalculated ${recalculatedCount} open payroll period(s) and updated staff breakdowns.`
            : 'Company settings and calculation rules successfully saved.',
      });
      setTimeout(() => setStatusBanner(null), 5000);
    } catch (err) {
      console.error('Error saving settings:', err);
      setStatusBanner({
        type: 'error',
        text: err instanceof Error ? `Failed to save settings: ${err.message}` : 'Failed to save settings.',
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-slate-200 dark:border-slate-800">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Company Configuration & Payroll Rules
            </h1>
            {!isSuperAdmin && (
              <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-amber-50 text-amber-700">
                Super Admin Only
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Configure enterprise identity, authorized signatories, default email templates, and statutory calculation rates.
          </p>
        </div>

        {isSuperAdmin && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCancelChanges}
              disabled={saving}
              className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Cancel</span>
            </button>
            <button
              onClick={handleSaveSettings}
              disabled={saving}
              className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 rounded-lg hover:bg-slate-800 shadow-sm disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving...' : 'Save Settings & Rates'}</span>
            </button>
          </div>
        )}
      </div>

      {statusBanner && (
        <div
          className={`p-3 text-xs rounded-lg border flex items-center justify-between ${
            statusBanner.type === 'error'
              ? 'bg-red-50 text-red-800 border-red-200 dark:bg-red-950/40 dark:text-red-200 dark:border-red-900'
              : 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:border-emerald-900'
          }`}
        >
          <span>{statusBanner.text}</span>
        </div>
      )}

      {/* Company Master Settings Form */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Corporate Profile Card */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <Building2 className="w-4 h-4 text-indigo-600" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Corporate Identity & Address
            </h2>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Company Legal Name
              </label>
              <input
                type="text"
                disabled={!isSuperAdmin}
                value={settings.companyName}
                onChange={(e) => setSettings({ ...settings, companyName: e.target.value })}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 disabled:opacity-75"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Registered Address (Appears on Salary Slips)
              </label>
              <textarea
                rows={2}
                disabled={!isSuperAdmin}
                value={settings.registeredAddress}
                onChange={(e) => setSettings({ ...settings, registeredAddress: e.target.value })}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 disabled:opacity-75"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Company Official Email
                </label>
                <input
                  type="email"
                  disabled={!isSuperAdmin}
                  value={settings.companyEmail}
                  onChange={(e) => setSettings({ ...settings, companyEmail: e.target.value })}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 disabled:opacity-75"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Official Phone
                </label>
                <input
                  type="text"
                  disabled={!isSuperAdmin}
                  value={settings.companyPhone}
                  onChange={(e) => setSettings({ ...settings, companyPhone: e.target.value })}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 disabled:opacity-75"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Authorized Signatory Name
                </label>
                <input
                  type="text"
                  disabled={!isSuperAdmin}
                  value={settings.authorizedSignatoryName}
                  onChange={(e) =>
                    setSettings({ ...settings, authorizedSignatoryName: e.target.value })
                  }
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 disabled:opacity-75"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Signatory Designation
                </label>
                <input
                  type="text"
                  disabled={!isSuperAdmin}
                  value={settings.authorizedSignatoryDesignation}
                  onChange={(e) =>
                    setSettings({ ...settings, authorizedSignatoryDesignation: e.target.value })
                  }
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 disabled:opacity-75"
                />
              </div>
            </div>

            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Authorized Signature (PNG)
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <div className="h-16 w-40 shrink-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 flex items-center justify-center overflow-hidden">
                  {settings.authorizedSignatorySignatureUrl ? (
                    <img
                      src={settings.authorizedSignatorySignatureUrl}
                      alt="Authorized signatory signature"
                      className="max-h-full max-w-full object-contain"
                    />
                  ) : (
                    <span className="text-[11px] text-slate-400">No signature uploaded</span>
                  )}
                </div>
                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    disabled={!isSuperAdmin}
                    onClick={() => signatureInputRef.current?.click()}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 disabled:opacity-50"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload PNG</span>
                  </button>
                  {settings.authorizedSignatorySignatureUrl && (
                    <button
                      type="button"
                      disabled={!isSuperAdmin}
                      onClick={() =>
                        setSettings({ ...settings, authorizedSignatorySignatureUrl: '' })
                      }
                      className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-600 bg-white dark:bg-slate-800 border border-red-200 dark:border-red-900 rounded-lg hover:bg-red-50 disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Remove</span>
                    </button>
                  )}
                </div>
                <input
                  ref={signatureInputRef}
                  type="file"
                  accept="image/png"
                  className="hidden"
                  onChange={handleSignatureUpload}
                />
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                PNG up to 1 MB. Appears above the signature line on generated salary slips.
              </p>
            </div>

            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Salary Slip Footer Notice
              </label>
              <input
                type="text"
                disabled={!isSuperAdmin}
                value={settings.salarySlipFooter}
                onChange={(e) => setSettings({ ...settings, salarySlipFooter: e.target.value })}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 disabled:opacity-75"
              />
            </div>
          </div>
        </div>

        {/* Calculation Rates & Parameters Card */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <Sliders className="w-4 h-4 text-emerald-600" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Configurable Payroll Calculation Rates
              </h2>
            </div>
            {isSuperAdmin && (
              <button
                type="button"
                onClick={handleSaveSettings}
                disabled={saving}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-xs disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? 'Saving...' : 'Save Rates'}</span>
              </button>
            )}
          </div>

          <div className="space-y-3 text-xs">
            <div className="p-3 bg-slate-50 dark:bg-slate-800/40 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] text-slate-500">
              Note: Saving updates active Draft/Calculated cycles and the Staff Dashboard immediately. Finalized periods retain their immutable snapshot.
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  CL + Monsoon Allowance (days)
                </label>
                <input
                  type="number"
                  min="0"
                  disabled={!isSuperAdmin}
                  value={rules.clAllowedPerMonth}
                  onChange={(e) =>
                    setRules({ ...rules, clAllowedPerMonth: safeNonNeg(e.target.value, 0) })
                  }
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-semibold"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  EL Permission Allowance (days)
                </label>
                <input
                  type="number"
                  min="0"
                  disabled={!isSuperAdmin}
                  value={rules.elAllowedWithinCL}
                  onChange={(e) =>
                    setRules({ ...rules, elAllowedWithinCL: safeNonNeg(e.target.value, 0) })
                  }
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-semibold"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  EL Excess Deduction Multiplier (x)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.1"
                  disabled={!isSuperAdmin}
                  value={rules.excessELMultiplier}
                  onChange={(e) =>
                    setRules({ ...rules, excessELMultiplier: safeNonNeg(e.target.value, 0) })
                  }
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-semibold"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Late Allowance (occurrences)
                </label>
                <input
                  type="number"
                  min="0"
                  disabled={!isSuperAdmin}
                  value={rules.lateAllowedGrace}
                  onChange={(e) =>
                    setRules({ ...rules, lateAllowedGrace: safeNonNeg(e.target.value, 0) })
                  }
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-semibold"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Lates per Deduction Block
                </label>
                <input
                  type="number"
                  min="1"
                  disabled={!isSuperAdmin}
                  value={rules.latesPerDeductionBlock}
                  onChange={(e) =>
                    setRules({ ...rules, latesPerDeductionBlock: safeNonNeg(e.target.value, 1) })
                  }
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-semibold"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Deduction Days per Late Block
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.1"
                  disabled={!isSuperAdmin}
                  value={rules.latePenaltyDaysPerPair}
                  onChange={(e) =>
                    setRules({ ...rules, latePenaltyDaysPerPair: safeNonNeg(e.target.value, 0) })
                  }
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-semibold"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Extra Break Deduction (₹/hr)
                </label>
                <input
                  type="number"
                  min="0"
                  disabled={!isSuperAdmin}
                  value={rules.extraBreakRatePerHour}
                  onChange={(e) =>
                    setRules({ ...rules, extraBreakRatePerHour: safeNonNeg(e.target.value, 0) })
                  }
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-semibold"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Early Leave Deduction (₹/hr)
                </label>
                <input
                  type="number"
                  min="0"
                  disabled={!isSuperAdmin}
                  value={rules.earlyLeaveRatePerHour}
                  onChange={(e) =>
                    setRules({ ...rules, earlyLeaveRatePerHour: safeNonNeg(e.target.value, 0) })
                  }
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-semibold"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Extra Hours Pay (₹/hr)
                </label>
                <input
                  type="number"
                  min="0"
                  disabled={!isSuperAdmin}
                  value={rules.extraHoursRatePerHour}
                  onChange={(e) =>
                    setRules({ ...rules, extraHoursRatePerHour: safeNonNeg(e.target.value, 0) })
                  }
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-semibold"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Holiday Hourly Pay (₹/hr)
                </label>
                <input
                  type="number"
                  min="0"
                  disabled={!isSuperAdmin}
                  value={rules.holidayHourlyRate}
                  onChange={(e) =>
                    setRules({ ...rules, holidayHourlyRate: safeNonNeg(e.target.value, 0) })
                  }
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-semibold"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Outdoor Work Pay — No Night Stay (₹/day)
                </label>
                <input
                  type="number"
                  min="0"
                  disabled={!isSuperAdmin}
                  value={rules.outdoorWorkRatePerDay}
                  onChange={(e) =>
                    setRules({ ...rules, outdoorWorkRatePerDay: safeNonNeg(e.target.value, 0) })
                  }
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-semibold"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Outdoor Work Pay — Stay Per Night (₹/night)
                </label>
                <input
                  type="number"
                  min="0"
                  disabled={!isSuperAdmin}
                  value={rules.outstationNightStayRate ?? 500}
                  onChange={(e) =>
                    setRules({ ...rules, outstationNightStayRate: safeNonNeg(e.target.value, 0) })
                  }
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-semibold"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Holiday Full-Day Multiplier
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.1"
                  disabled={!isSuperAdmin}
                  value={rules.holidayWorkingDayMultiplier}
                  onChange={(e) =>
                    setRules({ ...rules, holidayWorkingDayMultiplier: safeNonNeg(e.target.value, 0) })
                  }
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-semibold"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Payroll Email Sender Name
                </label>
                <input
                  type="text"
                  disabled={!isSuperAdmin}
                  value={settings.payrollEmailSenderName}
                  onChange={(e) =>
                    setSettings({ ...settings, payrollEmailSenderName: e.target.value })
                  }
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Payroll Email Sender Address
                </label>
                <input
                  type="email"
                  disabled={!isSuperAdmin}
                  value={settings.payrollEmailSenderAddress}
                  onChange={(e) =>
                    setSettings({ ...settings, payrollEmailSenderAddress: e.target.value })
                  }
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Company Timezone
                  </label>
                  <input
                    type="text"
                    disabled={!isSuperAdmin}
                    value={settings.companyTimezone || 'Asia/Kolkata'}
                    onChange={(e) =>
                      setSettings({ ...settings, companyTimezone: e.target.value })
                    }
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Next-Day Leave Cutoff (24h)
                  </label>
                  <input
                    type="time"
                    disabled={!isSuperAdmin}
                    value={(settings.nextDayLeaveCutoffTime || '19:00').slice(0, 5)}
                    onChange={(e) =>
                      setSettings({ ...settings, nextDayLeaveCutoffTime: e.target.value })
                    }
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Max Signature PNG (KB)
                  </label>
                  <input
                    type="number"
                    min="64"
                    max="5120"
                    disabled={!isSuperAdmin}
                    value={Math.round((settings.signatureMaxBytes || 1048576) / 1024)}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        signatureMaxBytes: safeNonNeg(e.target.value, 64) * 1024,
                      })
                    }
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="flex items-end pb-1">
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!isSuperAdmin}
                      checked={settings.nextDayElOnlyEnabled ?? true}
                      onChange={(e) =>
                        setSettings({ ...settings, nextDayElOnlyEnabled: e.target.checked })
                      }
                      className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <span>Enforce EL-only after 7 PM cutoff</span>
                  </label>
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Performance Point System Rules
                </h3>
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!isSuperAdmin}
                    checked={settings.pointSystemEnabled ?? true}
                    onChange={(e) =>
                      setSettings({ ...settings, pointSystemEnabled: e.target.checked })
                    }
                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  <span>Enable Point System</span>
                </label>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <label className="block text-slate-500 mb-1">OT (+ / hr)</label>
                  <input
                    type="number"
                    step="0.25"
                    disabled={!isSuperAdmin}
                    value={settings.pointPerOvertimeHour ?? 1}
                    onChange={(e) =>
                      setSettings({ ...settings, pointPerOvertimeHour: safeNonNeg(e.target.value, 0) })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Holiday (+ / day)</label>
                  <input
                    type="number"
                    step="0.25"
                    disabled={!isSuperAdmin}
                    value={settings.pointPerHolidayDay ?? 2}
                    onChange={(e) =>
                      setSettings({ ...settings, pointPerHolidayDay: safeNonNeg(e.target.value, 0) })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Outdoor (+ / day)</label>
                  <input
                    type="number"
                    step="0.25"
                    disabled={!isSuperAdmin}
                    value={settings.pointPerOutdoorDay ?? 1.5}
                    onChange={(e) =>
                      setSettings({ ...settings, pointPerOutdoorDay: safeNonNeg(e.target.value, 0) })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Without Late (+ / day)</label>
                  <input
                    type="number"
                    step="0.25"
                    disabled={!isSuperAdmin}
                    value={settings.pointWithoutLate ?? 0.25}
                    onChange={(e) =>
                      setSettings({ ...settings, pointWithoutLate: safeNonNeg(e.target.value, 0) })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Leave (- / day)</label>
                  <input
                    type="number"
                    step="0.25"
                    disabled={!isSuperAdmin}
                    value={settings.pointDeductionPerLeaveDay ?? 1}
                    onChange={(e) =>
                      setSettings({ ...settings, pointDeductionPerLeaveDay: safeNonNeg(e.target.value, 0) })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Late (- / block)</label>
                  <input
                    type="number"
                    step="0.25"
                    disabled={!isSuperAdmin}
                    value={settings.pointDeductionPerLate ?? 0.5}
                    onChange={(e) =>
                      setSettings({ ...settings, pointDeductionPerLate: safeNonNeg(e.target.value, 0) })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Early Leave (- / hr)</label>
                  <input
                    type="number"
                    step="0.25"
                    disabled={!isSuperAdmin}
                    value={settings.pointDeductionPerEarlyLeave ?? 0.5}
                    onChange={(e) =>
                      setSettings({ ...settings, pointDeductionPerEarlyLeave: safeNonNeg(e.target.value, 0) })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Extra Break (- / hr)</label>
                  <input
                    type="number"
                    step="0.25"
                    disabled={!isSuperAdmin}
                    value={settings.pointDeductionPerExtraBreak ?? 0.5}
                    onChange={(e) =>
                      setSettings({ ...settings, pointDeductionPerExtraBreak: safeNonNeg(e.target.value, 0) })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Topclues WorkTime Face-Scan Attendance Settings */}
      <WorkTimeSettingsPanel
        settings={settings}
        onChange={setSettings}
        isSuperAdmin={isSuperAdmin}
      />

      {/* Department Management */}
      <DepartmentManagementPanel
        onDepartmentsChanged={(nextDepartments) => {
          setSettings((prev) => ({ ...prev, departments: nextDepartments }));
          setSavedSettings((prev) => ({ ...prev, departments: nextDepartments }));
        }}
      />

      {/* Role Management & Rate Change History */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <RoleManagementPanel />

        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <History className="w-4 h-4 text-emerald-600" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Configuration &amp; Rate Change History
            </h2>
          </div>

          <div className="overflow-x-auto max-h-64 overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-[11px] text-slate-500 border-b border-slate-100 dark:border-slate-800">
                <tr>
                  <th className="py-2 pr-2 font-semibold">Rule</th>
                  <th className="py-2 px-2 font-semibold">Old → New</th>
                  <th className="py-2 px-2 font-semibold">By</th>
                  <th className="py-2 pl-2 font-semibold">When</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rateHistory.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-slate-400">
                      No rate changes recorded yet.
                    </td>
                  </tr>
                ) : (
                  rateHistory.map((item) => (
                    <tr key={item.id}>
                      <td className="py-2 pr-2 font-mono text-[11px]">{item.settingKey}</td>
                      <td className="py-2 px-2 font-mono text-[11px]">
                        {item.previousValue ?? '—'} → <span className="font-semibold text-emerald-600">{item.newValue ?? '—'}</span>
                      </td>
                      <td className="py-2 px-2 text-[11px] text-slate-500">{item.updatedBy}</td>
                      <td className="py-2 pl-2 text-[11px] text-slate-500 whitespace-nowrap">
                        {formatKolkataDateTime(item.updatedAt)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
