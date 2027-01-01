/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  AlertTriangle,
  Banknote,
  Download,
  FileSpreadsheet,
  FileText,
  Lock,
  Printer,
  ShieldAlert
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import * as XLSX from 'xlsx';
import { PayrollPeriod, PayrollRecord, StaffProfile } from '../../types';
import { getActivePayrollExport, listPayrollPeriods, listPayrollRecords, listStaff } from '../../lib/api';
import { logAuditEvent } from '../../lib/auditLogger';
import { formatIndianCurrency } from '../../lib/payrollCalculator';
import { useAuth } from '../../lib/authContext';

export const ReportsPage: React.FC = () => {
  const { userProfile, role } = useAuth();
  const isSuperAdmin = role === 'SUPER_ADMIN';
  const [periods, setPeriods] = useState<PayrollPeriod[]>([]);
  const [periodId, setPeriodId] = useState<string>('');
  const [records, setRecords] = useState<PayrollRecord[]>([]);
  const [staffList, setStaffList] = useState<StaffProfile[]>([]);
  const [activeReport, setActiveReport] = useState<string>('SUMMARY');
  const [loading, setLoading] = useState<boolean>(true);

  // Audited Bank Payment Export Modal
  const [isBankExportModalOpen, setIsBankExportModalOpen] = useState<boolean>(false);
  const [bankExportReason, setBankExportReason] = useState<string>('');
  const [exportingBank, setExportingBank] = useState<boolean>(false);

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
    Promise.all([
      listPayrollRecords(periodId),
      listStaff().catch(() => [] as StaffProfile[]),
    ])
      .then(([list, staff]) => {
        if (!active) return;
        setRecords(list);
        setStaffList(staff);
      })
      .catch((err) => {
        if (active) console.warn('Error loading reports:', err);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [periodId]);

  function downloadCSV(csvContent: string, fileName: string) {
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  const activeStaffIdSet = new Set(
    staffList.filter((s) => s.status === 'Active').map((s) => s.id)
  );
  const activeRecordsMap = new Map<string, PayrollRecord>();
  for (const r of records) {
    if (staffList.length > 0 && !activeStaffIdSet.has(r.staffId)) continue;
    if (!activeRecordsMap.has(r.staffId)) activeRecordsMap.set(r.staffId, r);
  }
  const activeRecords = Array.from(activeRecordsMap.values());

  // Export Standard CSV (Active employees only; Bank Account Number restricted to Super Admin)
  function handleExportStandardCSV() {
    let header = '';
    let rows: string[] = [];
    const bankHeader = isSuperAdmin ? ',Bank Account Number' : '';
    const bankCell = (r: PayrollRecord) =>
      isSuperAdmin ? `,"${String(r.accountNumberMasked || '').replace(/"/g, '""')}"` : '';

    if (activeReport === 'SUMMARY' || activeReport === 'LEDGER') {
      header = `Employee Code,Employee Name,Department,Designation,Monthly Base,LWP Deduct,Excess CL Deduct,Extra EL Deduct,Late Deduct,Break Deduct,Early Leave Deduct,Extra Payment,Overtime,Extra Hours Claim,Holiday Day Pymt,Holiday Hourly Pymt,Outdoor Pymt,Night Stay Pymt,Outdoor Claim,Expenses/Incentives,Gross Additions,Total Deductions,Net Salary${bankHeader}`;
      rows = activeRecords.map((r) =>
        `"${r.employeeCode}","${r.fullName}","${r.department}","${r.designation}",${r.monthlySalary},${r.lwpDeduction},${r.excessCLDeduction},${r.extraELDeduction},${r.lateDeduction},${r.extraBreakDeduction},${r.earlyLeaveDeduction},${r.extraPayment || 0},${r.extraHoursPayment},${r.extraHoursClaim || 0},${r.holidayDayPayment},${r.holidayHourlyPayment || 0},${r.outdoorPayment},${r.outstationNightStayPayment || 0},${r.outdoorClaim || 0},${r.expenseClaimsTotal || 0},${r.grossAdditions},${r.totalDeductions},${r.netSalary}${bankCell(r)}`
      );
    } else if (activeReport === 'ADDITIONS') {
      header = `Employee Code,Employee Name,Department,Extra Payment,OT Hrs,OT Pymt,Extra Hours Claim,Holiday Days,Holiday Day Pymt,Holiday Hrs,Holiday Hourly Pymt,Outdoor Days,Outdoor Pymt,Night Stay Days,Night Stay Pymt,Outdoor Claim,Expenses/Incentives,Gross Additions${bankHeader}`;
      rows = activeRecords.map((r) =>
        `"${r.employeeCode}","${r.fullName}","${r.department}",${r.extraPayment || 0},${r.extraHours || 0},${r.extraHoursPayment || 0},${r.extraHoursClaim || 0},${r.holidayWorkingDays || 0},${r.holidayDayPayment || 0},${r.holidayWorkingHours || 0},${r.holidayHourlyPayment || 0},${r.outdoorWorkingDays || 0},${r.outdoorPayment || 0},${r.outstationNightStayDays || 0},${r.outstationNightStayPayment || 0},${r.outdoorClaim || 0},${r.expenseClaimsTotal || 0},${r.grossAdditions || 0}${bankCell(r)}`
      );
    } else if (activeReport === 'ATTENDANCE') {
      header = `Employee Code,Employee Name,Department,LWP Days,CL Days,EL Count,Late Count,Extra Break Hrs,Early Leave Hrs,OT Hrs,Holiday Days,Holiday Hrs,Outdoor Days,Night Stay Days${bankHeader}`;
      rows = activeRecords.map((r) =>
        `"${r.employeeCode}","${r.fullName}","${r.department}",${r.lwpDays || 0},${r.clDays || 0},${r.elCount || 0},${r.lateCount || 0},${r.extraBreakHours || 0},${r.earlyLeaveHours || 0},${r.extraHours || 0},${r.holidayWorkingDays || 0},${r.holidayWorkingHours || 0},${r.outdoorWorkingDays || 0},${r.outstationNightStayDays || 0}${bankCell(r)}`
      );
    } else {
      header = `Employee Code,Employee Name,Department,Monthly Base,Gross Additions,Total Deductions,Net Salary${bankHeader}`;
      rows = activeRecords.map((r) =>
        `"${r.employeeCode}","${r.fullName}","${r.department}",${r.monthlySalary},${r.grossAdditions},${r.totalDeductions},${r.netSalary}${bankCell(r)}`
      );
    }

    const csvContent = `${header}\n${rows.join('\n')}`;
    downloadCSV(csvContent, `Topclues_${activeReport}_${periodId}.csv`);
  }

  // Super Admin Only: Export Bank Salary Excel (.xlsx) in exact bank upload format
  // Strictly Active employees fetched from backend SQL RPC (get_active_payroll_export).
  function formatBankMobile(mobile?: string): string {
    const digits = (mobile || '').replace(/\D/g, '');
    if (digits.length > 10 && digits.startsWith('91')) return digits.slice(2);
    if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
    return digits;
  }

  async function handleExportBankSalaryExcel() {
    if (!isSuperAdmin || !periodId) return;

    const activeExportRows = await getActivePayrollExport(periodId);
    if (activeExportRows.length === 0) {
      alert('No active employees found for this payroll period.');
      return;
    }

    const header = [
      'Name As per bank pass book',
      'A/C Number',
      'IFSC Code',
      'Total Salary',
      '',
      '',
      'Mobile No.',
      'Email ID',
      'Remark',
    ];

    const dataRows = activeExportRows.map((row) => [
      row.accountHolderName || row.fullName,
      row.accountNumberMasked || '',
      row.ifsc || '',
      row.netSalary,
      '',
      '',
      formatBankMobile(row.mobile),
      row.email || '',
      'Salary',
    ]);

    const ws = XLSX.utils.aoa_to_sheet([header, ...dataRows]);
    ws['!cols'] = [
      { wch: 28 },
      { wch: 18 },
      { wch: 15 },
      { wch: 14 },
      { wch: 8 },
      { wch: 8 },
      { wch: 15 },
      { wch: 28 },
      { wch: 12 },
    ];
    const selectedPeriod = periods.find((p) => p.id === periodId);
    const periodLabel = selectedPeriod
      ? `${selectedPeriod.month}_${selectedPeriod.year}`.replace(/[^a-zA-Z0-9_-]+/g, '_')
      : (periodId || 'Active_Staff').replace(/[^a-zA-Z0-9_-]+/g, '_');
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Salary Payout');
    XLSX.writeFile(wb, `Topclues_Salary_Bank_Payout_${periodLabel}.xlsx`);

    await logAuditEvent({
      actorUid: userProfile?.uid || 'SUPER_ADMIN',
      actorEmail: userProfile?.email || 'ceo@topclues.in',
      actorRole: 'SUPER_ADMIN',
      action: 'EXPORT_BANK_SALARY_EXCEL',
      entityType: 'BANK',
      entityId: periodId,
      details: {
        periodId,
        employeeCount: dataRows.length,
        activeOnly: true,
      },
    }).catch(() => {});
  }

  // Audited Bank Payment Export (Super Admin Only, Active Employees Only)
  async function handleConfirmBankPaymentExport() {
    if (!isSuperAdmin || !bankExportReason.trim() || activeRecords.length === 0) return;

    setExportingBank(true);
    try {
      const exportRows = await getActivePayrollExport(periodId);
      await logAuditEvent({
        actorUid: userProfile?.uid || 'SUPER_ADMIN',
        actorEmail: userProfile?.email || 'ceo@topclues.in',
        actorRole: role || 'SUPER_ADMIN',
        action: 'EXPORT_BANK_PAYMENT_FILE',
        entityType: 'BANK',
        entityId: periodId,
        details: {
          periodId,
          recordCount: exportRows.length,
          totalNetPayout: exportRows.reduce((s, r) => s + r.netSalary, 0),
          activeOnly: true,
          reason: bankExportReason.trim(),
        },
      });

      const header = 'Beneficiary Name,Account Number (Masked),IFSC Code,Amount,Payment Mode,Remarks';
      const rows = exportRows.map((r) => {
        const safeName = String(r.accountHolderName || r.fullName || '').replace(/"/g, '""');
        const safeAcc = String(r.accountNumberMasked || 'Not configured').replace(/"/g, '""');
        const safeIfsc = String(r.ifsc || 'Not configured').replace(/"/g, '""');
        return `"${safeName}","${safeAcc}","${safeIfsc}",${r.netSalary},"NEFT","Salary ${periodId}"`;
      });

      const csvContent = `${header}\n${rows.join('\n')}`;
      downloadCSV(csvContent, `Topclues_Bank_Payout_${periodId}_AUDITED.csv`);
      setIsBankExportModalOpen(false);
      setBankExportReason('');
      alert('Bank payment payout report exported and audit event logged.');
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to export bank payment file.');
    } finally {
      setExportingBank(false);
    }
  }

  const totalBase = activeRecords.reduce((s, r) => s + (r.monthlySalary || 0), 0);
  const totalAdd = activeRecords.reduce((s, r) => s + (r.grossAdditions || 0), 0);
  const totalDed = activeRecords.reduce((s, r) => s + (r.totalDeductions || 0), 0);
  const totalNet = activeRecords.reduce((s, r) => s + (r.netSalary || 0), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Payroll & Operational Reports
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Export compliant financial registers, attendance records, and controlled banking payment files.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
                  {p.month} {p.year}
                </option>
              ))
            )}
          </select>

          <button
            onClick={handleExportStandardCSV}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>

          <button
            onClick={() => window.print()}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 transition-colors"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print View</span>
          </button>
        </div>
      </div>

      {/* Report Selector Tabs */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {[
          { id: 'SUMMARY', label: 'Monthly Payroll Summary' },
          { id: 'LEDGER', label: 'Employee Salary Ledger' },
          { id: 'ATTENDANCE', label: 'Attendance & LWP/CL/EL Register' },
          { id: 'ADDITIONS', label: 'Additions & Overtime Register' },
          { id: 'DEDUCTIONS', label: 'Deductions & Late Register' },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveReport(tab.id)}
            className={`px-3 py-1.5 rounded-lg transition-colors font-medium ${
              activeReport === tab.id
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200'
            }`}
          >
            {tab.label}
          </button>
        ))}

        {isSuperAdmin && (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <button
              onClick={handleExportBankSalaryExcel}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold text-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 flex items-center gap-1.5 hover:bg-emerald-100"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Export Bank Salary Excel</span>
            </button>
            <button
              onClick={() => {
                setBankExportReason('');
                setIsBankExportModalOpen(true);
              }}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold text-amber-700 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 flex items-center gap-1.5 hover:bg-amber-100"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Bank Payment File (Audited)</span>
            </button>
          </div>
        )}
      </div>

      {/* Report Table Display */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-3 px-4 font-semibold">Employee</th>
                <th className="py-3 px-4 font-semibold">Department</th>
                <th className="py-3 px-4 font-semibold text-right">Base Salary</th>
                <th className="py-3 px-4 font-semibold text-right text-emerald-600">Additions</th>
                <th className="py-3 px-4 font-semibold text-right text-amber-600">Deductions</th>
                <th className="py-3 px-4 font-semibold text-right font-bold">Net Payout</th>
                <th className="py-3 px-4 font-semibold text-center">Bank Account</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    Loading report data...
                  </td>
                </tr>
              ) : activeRecords.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    No active employee records found.
                  </td>
                </tr>
              ) : (
                activeRecords.map((r) => (
                  <tr key={r.staffId} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">{r.fullName}</div>
                      <div className="text-[11px] font-mono text-slate-400">{r.employeeCode}</div>
                    </td>

                    <td className="py-3 px-4 text-slate-700 dark:text-slate-300">
                      {r.department}
                    </td>

                    <td className="py-3 px-4 text-right tabular-nums text-slate-900 dark:text-slate-100 font-medium">
                      {formatIndianCurrency(r.monthlySalary)}
                    </td>

                    <td className="py-3 px-4 text-right tabular-nums text-emerald-600 font-medium">
                      +{formatIndianCurrency(r.grossAdditions)}
                    </td>

                    <td className="py-3 px-4 text-right tabular-nums text-amber-600 font-medium">
                      -{formatIndianCurrency(r.totalDeductions)}
                    </td>

                    <td className="py-3 px-4 text-right tabular-nums font-bold text-slate-900 dark:text-slate-100">
                      {formatIndianCurrency(r.netSalary)}
                    </td>

                    <td className="py-3 px-4 text-center font-mono text-[11px] text-slate-500">
                      {r.accountNumberMasked || 'XXXXXX1234'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            <tfoot className="bg-slate-50 dark:bg-slate-800/80 border-t-2 border-slate-300 dark:border-slate-700 font-bold text-slate-900 dark:text-slate-100">
              <tr>
                <td className="py-3 px-4" colSpan={2}>
                  Period Grand Totals ({activeRecords.length} Active Staff)
                </td>
                <td className="py-3 px-4 text-right tabular-nums">
                  {formatIndianCurrency(totalBase)}
                </td>
                <td className="py-3 px-4 text-right tabular-nums text-emerald-600">
                  +{formatIndianCurrency(totalAdd)}
                </td>
                <td className="py-3 px-4 text-right tabular-nums text-amber-600">
                  -{formatIndianCurrency(totalDed)}
                </td>
                <td className="py-3 px-4 text-right tabular-nums text-indigo-700 dark:text-indigo-300">
                  {formatIndianCurrency(totalNet)}
                </td>
                <td className="py-3 px-4 text-center text-xs font-normal text-slate-400">
                  Calculated
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* AUDITED BANK PAYMENT EXPORT MODAL (Super Admin Only) */}
      {isSuperAdmin && isBankExportModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Export Bank Payment Disbursement File
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  This file is strictly for corporate banking batch transfers (NEFT / RTGS). Generating this export requires an audited business justification.
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Disbursement Justification *
              </label>
              <textarea
                required
                rows={2}
                placeholder="e.g. Monthly salary batch upload to HDFC Corporate NetBanking"
                value={bankExportReason}
                onChange={(e) => setBankExportReason(e.target.value)}
                className="w-full text-xs px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setIsBankExportModalOpen(false)}
                className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmBankPaymentExport}
                disabled={!bankExportReason.trim() || exportingBank || records.length === 0}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
              >
                {exportingBank ? 'Exporting...' : 'Authorize & Export Bank File'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
