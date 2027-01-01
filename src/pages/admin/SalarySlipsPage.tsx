/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  Archive,
  CheckCircle,
  Clock,
  Download,
  Mail,
  ShieldAlert
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { CompanySettings, PayrollPeriod, PayrollRecord, PayrollRuleConfig, StaffProfile, TermsVersion } from '../../types';
import { finalizeExpiredExits, getCompanySettings, getLatestPublishedTerms, getPayrollRules, getTerm, listPayrollPeriods, listPayrollRecords, listStaff } from '../../lib/api';
import { queueOrSendSalarySlipEmail } from '../../lib/emailService';
import { BulkSendSlipEmailsButton } from '../../components/payroll/BulkSendSlipEmailsButton';
import {
  generateBulkSalarySlipsZip,
  generateSalarySlipPDF,
  getBulkSalarySlipsZipFileName,
  getSalarySlipFileName,
} from '../../lib/pdfGenerator';
import { DEFAULT_PAYROLL_RULES, formatIndianCurrency } from '../../lib/payrollCalculator';
import { useAuth } from '../../lib/authContext';

export const SalarySlipsPage: React.FC = () => {
  const { userProfile, role } = useAuth();
  const [periods, setPeriods] = useState<PayrollPeriod[]>([]);
  const [periodId, setPeriodId] = useState<string>('');
  const [records, setRecords] = useState<PayrollRecord[]>([]);
  const [staffById, setStaffById] = useState<Map<string, StaffProfile>>(new Map());
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ACTIVE');
  const [company, setCompanySettings] = useState<CompanySettings | null>(null);
  const [terms, setTerms] = useState<TermsVersion | null>(null);
  const [rules, setRules] = useState<PayrollRuleConfig>(DEFAULT_PAYROLL_RULES);
  const [loading, setLoading] = useState<boolean>(true);
  const [sendingEmailStaffId, setSendingEmailStaffId] = useState<string | null>(null);
  const [selectedStaffIds, setSelectedStaffIds] = useState<Set<string>>(new Set());
  const [bulkDownloading, setBulkDownloading] = useState<boolean>(false);

  useEffect(() => {
    listPayrollPeriods()
      .then((loaded) => {
        setPeriods(loaded);
        if (loaded.length > 0) {
          setPeriodId((prev) => prev || loaded[0].id);
        } else {
          setLoading(false);
        }
      })
      .catch(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!periodId) return;
    let active = true;
    setLoading(true);
    void finalizeExpiredExits()
      .catch(() => undefined)
      .then(() =>
        Promise.all([
          getCompanySettings(),
          getLatestPublishedTerms().then((t) => t || getTerm('terms-v1.0')),
          getPayrollRules(DEFAULT_PAYROLL_RULES.id),
          listPayrollRecords(periodId),
          listStaff().catch(() => [] as StaffProfile[]),
        ])
      )
      .then(([companyRes, termsVersion, loadedRules, list, staffList]) => {
        if (!active) return;
        if (companyRes) setCompanySettings(companyRes);
        if (termsVersion) setTerms(termsVersion);
        setRules(loadedRules ?? DEFAULT_PAYROLL_RULES);
        setRecords(list);
        setStaffById(new Map(staffList.map((s) => [s.id, s])));
        setSelectedStaffIds(new Set());
      })
      .catch((err) => {
        if (active) console.warn('Error loading slips:', err);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [periodId]);

  function handleDownloadPDF(record: PayrollRecord) {
    if (!company) return;

    const [yearStr, monthStr] = periodId.split('-');
    const monthNames = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December'
    ];
    const monthName = monthNames[parseInt(monthStr, 10) - 1] || 'Current';
    const year = parseInt(yearStr, 10);
    const slipNumber = `TCS-${periodId}-${record.employeeCode}-v${record.slipVersion || 1}`;

    const doc = generateSalarySlipPDF({
      record,
      monthName,
      year,
      company,
      terms: terms || undefined,
      slipNumber,
      version: record.slipVersion || 1,
      rules,
    });

    const fileName = getSalarySlipFileName(record.fullName, monthName, year);
    doc.save(fileName);
  }

  function getPeriodMonthAndYear() {
    const [yearStr, monthStr] = periodId.split('-');
    const monthNames = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December'
    ];
    const monthName = monthNames[parseInt(monthStr, 10) - 1] || 'Current';
    const year = parseInt(yearStr, 10);
    return { monthName, year };
  }

  function getStaffStatusMeta(staffId: string): { status: StaffProfile['status']; isInactive: boolean; leavingDate?: string } {
    const member = staffById.get(staffId);
    const status: StaffProfile['status'] = member?.status ?? 'Active';
    return {
      status,
      isInactive: status !== 'Active',
      leavingDate: member?.leavingDate?.slice(0, 10),
    };
  }

  const activeCount = records.filter((r) => !getStaffStatusMeta(r.staffId).isInactive).length;
  const inactiveCount = records.length - activeCount;

  const filteredRecords = records.filter((r) => {
    const meta = getStaffStatusMeta(r.staffId);
    if (statusFilter === 'ACTIVE') return !meta.isInactive;
    if (statusFilter === 'INACTIVE') return meta.isInactive;
    return true;
  });

  function toggleSelectAll() {
    if (filteredRecords.length > 0 && filteredRecords.every((r) => selectedStaffIds.has(r.staffId))) {
      setSelectedStaffIds(new Set());
    } else {
      setSelectedStaffIds(new Set(filteredRecords.map((r) => r.staffId)));
    }
  }

  function toggleSelectOne(staffId: string) {
    setSelectedStaffIds((prev) => {
      const next = new Set(prev);
      if (next.has(staffId)) {
        next.delete(staffId);
      } else {
        next.add(staffId);
      }
      return next;
    });
  }

  async function handleBulkDownloadZip() {
    if (!company || filteredRecords.length === 0 || bulkDownloading) return;

    const targetRecords =
      selectedStaffIds.size > 0
        ? filteredRecords.filter((r) => selectedStaffIds.has(r.staffId))
        : filteredRecords;
    if (targetRecords.length === 0) return;

    setBulkDownloading(true);
    try {
      const { monthName, year } = getPeriodMonthAndYear();
      const zipBlob = await generateBulkSalarySlipsZip(
        targetRecords.map((record) => ({
          record,
          monthName,
          year,
          company,
          terms: terms || undefined,
          slipNumber: `TCS-${periodId}-${record.employeeCode}-v${record.slipVersion || 1}`,
          version: record.slipVersion || 1,
          rules,
        }))
      );

      const url = URL.createObjectURL(zipBlob);
      const link = document.createElement('a');
      link.href = url;
      link.download = getBulkSalarySlipsZipFileName(monthName, year);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to generate bulk salary slips ZIP.');
    } finally {
      setBulkDownloading(false);
    }
  }

  async function handleSendIndividualEmail(record: PayrollRecord) {
    if (!company) return;
    setSendingEmailStaffId(record.staffId);

    const [yearStr, monthStr] = periodId.split('-');
    const monthNames = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December'
    ];
    const monthName = monthNames[parseInt(monthStr, 10) - 1] || 'Current';

    try {
      const res = await queueOrSendSalarySlipEmail({
        record,
        monthName,
        year: parseInt(yearStr, 10),
        company,
        senderUid: userProfile?.uid || 'HR',
        senderEmail: userProfile?.email || 'hr@topclues.in',
        senderRole: (role as 'SUPER_ADMIN' | 'HR') || 'HR',
      });

      if (res.success) {
        setRecords((prev) =>
          prev.map((r) => (r.staffId === record.staffId ? { ...r, emailStatus: 'Sent' } : r))
        );
        alert(`Salary slip email sent successfully to ${record.fullName}.`);
      } else {
        alert(`Email delivery failed: ${res.message}`);
      }
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to send salary slip email.');
    } finally {
      setSendingEmailStaffId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Generated Salary Slips
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Download professional A4 PDF statements and dispatch individual authenticated email links.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleBulkDownloadZip}
            disabled={loading || !company || filteredRecords.length === 0 || bulkDownloading}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
          >
            <Archive className="w-3.5 h-3.5" />
            <span>
              {bulkDownloading
                ? 'Preparing ZIP...'
                : selectedStaffIds.size > 0
                ? `Download ZIP (${selectedStaffIds.size})`
                : `Bulk Download ZIP (${filteredRecords.length})`}
            </span>
          </button>
          <BulkSendSlipEmailsButton
            periodId={periodId}
            records={records}
            company={company}
            senderUid={userProfile?.uid || 'HR'}
            senderEmail={userProfile?.email || 'hr@topclues.in'}
            senderRole={(role as 'SUPER_ADMIN' | 'HR') || 'HR'}
            onCompleted={(sentIds, failedCount) => {
              if (sentIds.length > 0) {
                const sentSet = new Set(sentIds);
                setRecords((prev) =>
                  prev.map((r) => (sentSet.has(r.staffId) ? { ...r, emailStatus: 'Sent' } : r))
                );
              }
              alert(
                `Bulk email completed: ${sentIds.length} sent${
                  failedCount > 0 ? `, ${failedCount} failed` : ''
                }.`
              );
            }}
          />
          <select
            value={periodId}
            onChange={(e) => setPeriodId(e.target.value)}
            className="text-xs px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-medium"
          >
            {periods.length === 0 ? (
              <option value="">No periods available</option>
            ) : (
              periods.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.month} {p.year} ({p.daysInMonth} Days)
                </option>
              ))
            )}
          </select>
        </div>
      </div>

      {/* Status Filter Tabs (All / Active / Inactive & Left) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-xs">
          {(
            [
              { key: 'ALL', label: `All (${records.length})` },
              { key: 'ACTIVE', label: `Active (${activeCount})` },
              { key: 'INACTIVE', label: `Inactive / Left (${inactiveCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                setStatusFilter(tab.key);
                setSelectedStaffIds(new Set());
              }}
              className={`px-3 py-1 rounded-md font-semibold transition-colors ${
                statusFilter === tab.key
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {inactiveCount > 0 && (
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Historical salary slips for inactive/exited staff are permanently retained for HR &amp; CEO records.
          </p>
        )}
      </div>

      {/* Salary Slips Table */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-3 px-4 w-10">
                  <input
                    type="checkbox"
                    aria-label="Select all salary slips"
                    checked={filteredRecords.length > 0 && filteredRecords.every((r) => selectedStaffIds.has(r.staffId))}
                    onChange={toggleSelectAll}
                    disabled={filteredRecords.length === 0}
                    className="rounded border-slate-300 dark:border-slate-600"
                  />
                </th>
                <th className="py-3 px-4 font-semibold">Slip Identifier</th>
                <th className="py-3 px-4 font-semibold">Employee</th>
                <th className="py-3 px-4 font-semibold">Staff Status</th>
                <th className="py-3 px-4 font-semibold">Department</th>
                <th className="py-3 px-4 font-semibold text-right">Net Payout</th>
                <th className="py-3 px-4 font-semibold">Version</th>
                <th className="py-3 px-4 font-semibold">Email Delivery</th>
                <th className="py-3 px-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-400">
                    Loading salary slips...
                  </td>
                </tr>
              ) : filteredRecords.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-400">
                    {records.length === 0
                      ? 'No salary slips generated for this period yet. Click "Generate Slips" in the Payroll tab.'
                      : 'No salary slips match the selected staff status filter.'}
                  </td>
                </tr>
              ) : (
                filteredRecords.map((r) => {
                  const slipNumber = `TCS-${periodId}-${r.employeeCode}-v${r.slipVersion || 1}`;
                  const statusMeta = getStaffStatusMeta(r.staffId);
                  return (
                    <tr key={r.staffId} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4">
                        <input
                          type="checkbox"
                          aria-label={`Select ${r.fullName}`}
                          checked={selectedStaffIds.has(r.staffId)}
                          onChange={() => toggleSelectOne(r.staffId)}
                          className="rounded border-slate-300 dark:border-slate-600"
                        />
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                        {slipNumber}
                      </td>

                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">{r.fullName}</div>
                        <div className="text-[11px] text-slate-400 font-mono">{r.employeeCode}</div>
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            statusMeta.status === 'Active'
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                              : statusMeta.status === 'Left'
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                              : 'bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                          }`}
                        >
                          {statusMeta.status}
                        </span>
                        {statusMeta.isInactive && statusMeta.leavingDate && (
                          <div className="text-[10px] text-slate-400 mt-0.5 font-mono">
                            LWD {statusMeta.leavingDate}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4 text-slate-700 dark:text-slate-300">
                        {r.department}
                      </td>

                      <td className="py-3 px-4 text-right font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                        {formatIndianCurrency(r.netSalary)}
                      </td>

                      <td className="py-3 px-4">
                        <span className="px-2 py-0.5 rounded text-[11px] font-mono bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                          v{r.slipVersion || 1}
                        </span>
                      </td>

                      <td className="py-3 px-4">
                        {r.emailStatus === 'Sent' ? (
                          <span className="flex items-center gap-1 text-[11px] text-emerald-600 font-medium">
                            <CheckCircle className="w-3.5 h-3.5" />
                            <span>Delivered</span>
                          </span>
                        ) : r.emailStatus === 'Failed' ? (
                          <span className="flex items-center gap-1 text-[11px] text-red-600 font-medium">
                            <ShieldAlert className="w-3.5 h-3.5" />
                            <span>Failed</span>
                          </span>
                        ) : (
                          <span className="flex items-center gap-1 text-[11px] text-slate-400 font-medium">
                            <Clock className="w-3.5 h-3.5" />
                            <span>Not Sent</span>
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right space-x-2">
                        <button
                          onClick={() => handleDownloadPDF(r)}
                          className="px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 rounded transition-colors inline-flex items-center gap-1"
                        >
                          <Download className="w-3 h-3" />
                          <span>PDF</span>
                        </button>

                        <button
                          onClick={() => handleSendIndividualEmail(r)}
                          disabled={sendingEmailStaffId === r.staffId}
                          className="px-2.5 py-1 text-xs font-semibold text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 hover:bg-slate-800 rounded transition-colors inline-flex items-center gap-1 disabled:opacity-50"
                        >
                          <Mail className="w-3 h-3" />
                          <span>{sendingEmailStaffId === r.staffId ? 'Sending...' : 'Email'}</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
