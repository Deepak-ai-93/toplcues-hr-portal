/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Calendar, Download, FileText, RefreshCw } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CompanySettings, PayrollPeriod, PayrollRecord, PayrollRuleConfig, SalaryRevision, TermsVersion } from '../../types';
import {
  getCompanySettings,
  getPayrollRecord,
  getPayrollRules,
  getTerm,
  listPayrollPeriods,
  listSalaryRevisions,
} from '../../lib/api';
import { generateSalarySlipPDF, getSalarySlipFileName } from '../../lib/pdfGenerator';
import {
  calculatePayroll,
  DEFAULT_PAYROLL_RULES,
  formatIndianCurrency,
  getCurrentIstPeriodId,
  getDaysInPeriod,
} from '../../lib/payrollCalculator';
import { useAuth } from '../../lib/authContext';

export const StaffSalaryHistoryPage: React.FC = () => {
  const { staffProfile } = useAuth();
  const [historyRecords, setHistoryRecords] = useState<PayrollRecord[]>([]);
  const [periods, setPeriods] = useState<PayrollPeriod[]>([]);
  const [company, setCompanySettings] = useState<CompanySettings | null>(null);
  const [terms, setTerms] = useState<TermsVersion | null>(null);
  const [rules, setRules] = useState<PayrollRuleConfig>(DEFAULT_PAYROLL_RULES);
  const [revisions, setRevisions] = useState<SalaryRevision[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const isFetchingRef = useRef<boolean>(false);

  const loadSalaryHistory = useCallback(async () => {
    if (!staffProfile || isFetchingRef.current) return;
    isFetchingRef.current = true;
    setLoading(true);
    try {
      const [loadedCompany, termsVersion, loadedRules, loadedPeriods, loadedRevisions] = await Promise.all([
        getCompanySettings(),
        getTerm('terms-v1.0'),
        getPayrollRules(DEFAULT_PAYROLL_RULES.id),
        listPayrollPeriods(),
        listSalaryRevisions(staffProfile.id),
      ]);
      setRevisions(loadedRevisions);

      if (loadedCompany) setCompanySettings(loadedCompany);
      if (termsVersion) setTerms(termsVersion);
      const effectiveRules = loadedRules ?? DEFAULT_PAYROLL_RULES;
      setRules(effectiveRules);
      setPeriods(loadedPeriods);

      const periodIds =
        loadedPeriods.length > 0 ? loadedPeriods.map((p) => p.id) : [getCurrentIstPeriodId()];
      const fetched = await Promise.all(
        periodIds.map(async (pId) => {
          const rec = await getPayrollRecord(pId, staffProfile.id);
          if (!rec) return null;
          const period = loadedPeriods.find((p) => p.id === pId);
          if (!period || period.status === 'Draft' || period.status === 'Calculated') {
            const days = period?.daysInMonth || rec.payrollDays || getDaysInPeriod(pId);
            return { ...rec, ...calculatePayroll(rec, days, effectiveRules) };
          }
          return rec;
        })
      );

      setHistoryRecords(fetched.filter((r): r is PayrollRecord => r !== null));
    } catch (err) {
      console.warn('Salary history load error:', err);
    } finally {
      isFetchingRef.current = false;
      setLoading(false);
    }
  }, [staffProfile?.id]);

  useEffect(() => {
    void loadSalaryHistory();
  }, [loadSalaryHistory]);

  useEffect(() => {
    const handleFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void loadSalaryHistory();
      }
    };
    window.addEventListener('focus', handleFocusOrVisible);
    document.addEventListener('visibilitychange', handleFocusOrVisible);
    return () => {
      window.removeEventListener('focus', handleFocusOrVisible);
      document.removeEventListener('visibilitychange', handleFocusOrVisible);
    };
  }, [loadSalaryHistory]);

  function getPeriodMeta(pId: string) {
    const period = periods.find((p) => p.id === pId);
    const monthNames = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December',
    ];
    const [yearStr, monthStr] = pId.split('-');
    return {
      monthName: period?.month || monthNames[parseInt(monthStr, 10) - 1] || 'Current',
      year: period?.year || parseInt(yearStr, 10) || 2026,
      days: period?.daysInMonth || getDaysInPeriod(pId),
    };
  }

  function canDownloadRecordSlip(record: PayrollRecord): boolean {
    const matchedPeriod = periods.find((p) => p.id === record.periodId);
    return (
      record.slipStatus === 'Generated' ||
      record.slipStatus === 'Published' ||
      matchedPeriod?.status === 'Finalized' ||
      matchedPeriod?.status === 'Closed'
    );
  }

  function handleDownloadPDF(record: PayrollRecord) {
    if (!canDownloadRecordSlip(record)) return;
    if (!company) return;
    const { monthName, year } = getPeriodMeta(record.periodId);
    const doc = generateSalarySlipPDF({
      record,
      monthName,
      year,
      company,
      terms: terms || undefined,
      slipNumber: `TCS-${record.periodId}-${record.employeeCode}-v${record.slipVersion || 1}`,
      version: record.slipVersion || 1,
      rules,
    });

    const fileName = getSalarySlipFileName(record.fullName, monthName, year);
    doc.save(fileName);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            My Salary History & Compensation Ledger
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Review historical compensation breakdowns, additions, deductions, and official A4 PDF salary slips.
          </p>
        </div>
        <button
          onClick={() => void loadSalaryHistory()}
          disabled={loading}
          className="self-start sm:self-center flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-3 px-4 font-semibold">Period</th>
                <th className="py-3 px-4 font-semibold text-right">Base Salary</th>
                <th className="py-3 px-4 font-semibold text-right text-emerald-600">Additions</th>
                <th className="py-3 px-4 font-semibold text-right text-amber-600">Deductions</th>
                <th className="py-3 px-4 font-semibold text-right font-bold">Net Salary Paid</th>
                <th className="py-3 px-4 font-semibold">Slip Version</th>
                <th className="py-3 px-4 font-semibold text-right">Download</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {historyRecords.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    No historical salary records published yet.
                  </td>
                </tr>
              ) : (
                historyRecords.map((r) => {
                  const meta = getPeriodMeta(r.periodId);
                  return (
                  <tr key={r.periodId} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-semibold text-slate-900 dark:text-slate-100">
                      {meta.monthName} {meta.year} ({meta.days} Days)
                    </td>

                    <td className="py-3 px-4 text-right tabular-nums text-slate-700 dark:text-slate-300">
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

                    <td className="py-3 px-4">
                      <span className="px-2 py-0.5 rounded text-[11px] font-mono bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        v{r.slipVersion || 1}
                      </span>
                    </td>

                    <td className="py-3 px-4 text-right">
                      {(() => {
                        const canDownload = canDownloadRecordSlip(r);
                        return (
                          <button
                            onClick={() => handleDownloadPDF(r)}
                            disabled={!canDownload}
                            title={
                              canDownload
                                ? 'Download Salary Slip PDF'
                                : 'Available after HR / Super Admin approves and generates this salary slip'
                            }
                            className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 hover:bg-slate-800 rounded-lg inline-flex items-center gap-1.5 shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>{canDownload ? 'Download PDF' : 'Pending Approval'}</span>
                          </button>
                        );
                      })()}
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {revisions.length > 0 && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Salary Revision History
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-2.5 px-4 font-semibold">Effective From</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Previous</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Revised</th>
                  <th className="py-2.5 px-4 font-semibold">Reason</th>
                  <th className="py-2.5 px-4 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {revisions.map((rev) => (
                  <tr key={rev.id}>
                    <td className="py-2.5 px-4 font-mono">{rev.effectiveFrom}</td>
                    <td className="py-2.5 px-4 text-right font-mono">
                      {formatIndianCurrency(rev.currentSalary)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono font-semibold text-indigo-600 dark:text-indigo-400">
                      {formatIndianCurrency(rev.proposedSalary)}
                    </td>
                    <td className="py-2.5 px-4">{rev.reason}</td>
                    <td className="py-2.5 px-4 font-semibold">{rev.status.replace('_', ' ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
