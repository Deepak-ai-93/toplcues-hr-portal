/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  AlertCircle,
  Building2,
  CheckCircle,
  CreditCard,
  History,
  Lock,
  Plus,
  Send,
  ShieldCheck,
  Trash2
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { BankAccountType, BankChangeRequest } from '../../types';
import { clearMyBankDetails, listBankChangeRequests, submitBankChangeRequest } from '../../lib/api';
import { logAuditEvent } from '../../lib/auditLogger';
import { formatKolkataDateTime } from '../../lib/payrollCalculator';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/authContext';

export const StaffBankDetailsPage: React.FC = () => {
  const { staffProfile, userProfile, role, refreshStaffProfile } = useAuth();
  const hasBankDetails = Boolean(
    staffProfile?.bankName && staffProfile?.accountNumberMasked && staffProfile?.ifsc
  );
  const [requests, setRequests] = useState<BankChangeRequest[]>([]);
  const [isRequestModalOpen, setIsRequestModalOpen] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [deleting, setDeleting] = useState<boolean>(false);
  const [formErrors, setFormErrors] = useState<string[]>([]);

  async function handleDeleteBankDetails() {
    if (!staffProfile || !userProfile || deleting) return;
    const confirmed = window.confirm(
      'Are you sure you want to delete your saved bank details? You can add new bank details anytime.'
    );
    if (!confirmed) return;

    setDeleting(true);
    try {
      await clearMyBankDetails();
      await logAuditEvent({
        actorUid: userProfile.uid,
        actorEmail: userProfile.email,
        actorRole: role || 'STAFF',
        action: 'DELETE_OWN_BANK_DETAILS',
        entityType: 'BANK',
        entityId: staffProfile.id,
        details: { staffId: staffProfile.id },
      }).catch(() => {});
      await refreshStaffProfile();
      await loadRequests();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to delete bank details.');
    } finally {
      setDeleting(false);
    }
  }

  const [formData, setFormData] = useState({
    accountHolderName: staffProfile?.fullName || '',
    bankName: '',
    accountNumber: '',
    confirmAccountNumber: '',
    ifsc: '',
    branchName: '',
    accountType: 'Savings' as BankAccountType,
    upiId: '',
  });

  useEffect(() => {
    loadRequests();
    if (!staffProfile?.id) return;

    const channel = supabase
      .channel(`staff_bank_realtime_${staffProfile.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'bank_change_requests',
          filter: `staff_id=eq.${staffProfile.id}`,
        },
        () => {
          loadRequests();
          refreshStaffProfile();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [staffProfile?.id]);

  async function loadRequests() {
    if (!staffProfile) return;
    try {
      const list = await listBankChangeRequests(staffProfile.id);
      list.sort((a, b) => (b.submittedAt || '').localeCompare(a.submittedAt || ''));
      setRequests(list);
    } catch (err) {
      console.warn('Error loading bank change requests:', err);
    }
  }

  async function handleSubmitRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!staffProfile || !userProfile || submitting) return;

    const errors: string[] = [];
    if (!formData.bankName.trim()) errors.push('Bank Name is required.');
    if (!formData.accountNumber.trim()) errors.push('Account Number is required.');
    if (formData.accountNumber !== formData.confirmAccountNumber) {
      errors.push('Account numbers do not match.');
    }
    const ifscRegex = /^[A-Z]{4}0[A-Z0-9]{6}$/;
    if (!ifscRegex.test(formData.ifsc.toUpperCase())) {
      errors.push('Invalid Indian IFSC code format (e.g. HDFC0001234).');
    }

    if (errors.length > 0) {
      setFormErrors(errors);
      return;
    }

    setFormErrors([]);
    setSubmitting(true);

    try {
      const masked = 'XXXXXX' + formData.accountNumber.slice(-4);
      const created = await submitBankChangeRequest({
        accountHolderName: formData.accountHolderName.trim(),
        bankName: formData.bankName.trim(),
        accountNumberMasked: masked,
        ifsc: formData.ifsc.trim().toUpperCase(),
        branchName: formData.branchName.trim() || 'Main Branch',
        accountType: formData.accountType,
        upiId: formData.upiId.trim() || undefined,
      });

      await logAuditEvent({
        actorUid: userProfile.uid,
        actorEmail: userProfile.email,
        actorRole: role || 'STAFF',
        action: 'SUBMIT_BANK_CHANGE_REQUEST',
        entityType: 'BANK',
        entityId: created.id,
        details: {
          staffId: staffProfile.id,
          bankName: created.bankName,
          accountNumberMasked: masked,
          ifsc: created.ifsc,
        },
      });

      setIsRequestModalOpen(false);
      await loadRequests();
      alert(
        'Bank detail change request submitted! CEO and HR have been notified, and your profile will be updated once approved.'
      );
    } catch (err) {
      console.error('Submit bank request error:', err);
      alert('Failed to submit request. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Bank Account & Payout Details
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Your salary is disbursed via direct NEFT/RTGS to your verified account. Complete numbers are protected.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => {
              setFormErrors([]);
              setFormData({
                accountHolderName: staffProfile?.accountHolderName || staffProfile?.fullName || '',
                bankName: staffProfile?.bankName || '',
                accountNumber: '',
                confirmAccountNumber: '',
                ifsc: staffProfile?.ifsc || '',
                branchName: staffProfile?.branchName || '',
                accountType: staffProfile?.accountType || 'Savings',
                upiId: '',
              });
              setIsRequestModalOpen(true);
            }}
            className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 rounded-lg hover:bg-slate-800 shadow-sm"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{hasBankDetails ? 'Edit / Update Bank Details' : 'Add Bank Details'}</span>
          </button>

          {hasBankDetails && (
            <button
              type="button"
              disabled={deleting}
              onClick={handleDeleteBankDetails}
              className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-rose-700 bg-rose-50 dark:bg-rose-950/40 dark:text-rose-300 border border-rose-200 dark:border-rose-900 rounded-lg hover:bg-rose-100 disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{deleting ? 'Deleting...' : 'Delete Bank Details'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Currently Active Verified Bank Details Card */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-indigo-600" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Active Disbursement Account
            </h2>
          </div>
          <span className="px-2 py-0.5 rounded text-[11px] font-mono font-medium bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
            {hasBankDetails ? staffProfile?.bankVerificationStatus || 'Pending' : 'Not Configured'}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800">
            <span className="text-slate-400">Account Holder</span>
            <div className="font-semibold text-slate-800 dark:text-slate-200 mt-0.5">
              {staffProfile?.accountHolderName || 'Not configured'}
            </div>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800">
            <span className="text-slate-400">Bank Name</span>
            <div className="font-semibold text-slate-800 dark:text-slate-200 mt-0.5">
              {staffProfile?.bankName || 'Not configured'}
            </div>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800">
            <span className="text-slate-400">Account Number (Masked)</span>
            <div className="font-mono font-bold text-slate-900 dark:text-slate-100 mt-0.5">
              {staffProfile?.accountNumberMasked || 'Not configured'}
            </div>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800">
            <span className="text-slate-400">IFSC Code</span>
            <div className="font-mono font-bold text-slate-900 dark:text-slate-100 mt-0.5">
              {staffProfile?.ifsc || 'Not configured'}
            </div>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800">
            <span className="text-slate-400">Branch Name</span>
            <div className="font-semibold text-slate-800 dark:text-slate-200 mt-0.5">
              {staffProfile?.branchName || 'Not configured'}
            </div>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800">
            <span className="text-slate-400">Account Type</span>
            <div className="font-semibold text-slate-800 dark:text-slate-200 mt-0.5">
              {staffProfile?.accountType || 'Not configured'}
            </div>
          </div>
        </div>

        <div className="text-[11px] text-slate-400 flex items-center gap-1.5 pt-2">
          <Lock className="w-3.5 h-3.5" />
          <span>Full account numbers are encrypted with KMS and never exposed in browser storage or client scripts.</span>
        </div>
      </div>

      {/* Submitted Requests History */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Bank Update Request History
          </h3>
          <span className="text-xs text-slate-400">
            Preserves current verified payout details until approved by HR.
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-3 px-4 font-semibold">Request ID</th>
                <th className="py-3 px-4 font-semibold">Proposed Bank</th>
                <th className="py-3 px-4 font-semibold">Proposed Account</th>
                <th className="py-3 px-4 font-semibold">IFSC</th>
                <th className="py-3 px-4 font-semibold">Submitted On</th>
                <th className="py-3 px-4 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {requests.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-400">
                    No pending or past bank update requests.
                  </td>
                </tr>
              ) : (
                requests.map((req) => (
                  <tr key={req.id}>
                    <td className="py-3 px-4 font-mono text-slate-500">{req.id}</td>
                    <td className="py-3 px-4 font-semibold">{req.bankName}</td>
                    <td className="py-3 px-4 font-mono">{req.accountNumberMasked}</td>
                    <td className="py-3 px-4 font-mono">{req.ifsc}</td>
                    <td className="py-3 px-4 font-mono text-slate-400">
                      {formatKolkataDateTime(req.submittedAt)}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-mono font-medium ${
                          req.status === 'Verified'
                            ? 'bg-emerald-100 text-emerald-800'
                            : req.status === 'Rejected'
                            ? 'bg-red-100 text-red-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {req.status}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* REQUEST UPDATE MODAL */}
      {isRequestModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {hasBankDetails ? 'Edit / Update Bank Details' : 'Add Bank Details'}
            </h3>
            <p className="text-xs text-slate-500">
              Please enter your name and account number exactly as printed on your bank passbook. Changes are sent to HR &amp; CEO for approval.
            </p>

            {formErrors.length > 0 && (
              <div className="p-3 bg-red-50 text-red-700 text-xs rounded-lg space-y-1">
                {formErrors.map((err, i) => (
                  <div key={i}>• {err}</div>
                ))}
              </div>
            )}

            <form onSubmit={handleSubmitRequest} className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Account Holder Name (As per Bank Passbook) *
                </label>
                <input
                  type="text"
                  required
                  value={formData.accountHolderName}
                  onChange={(e) => setFormData({ ...formData, accountHolderName: e.target.value })}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Bank Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. ICICI Bank, State Bank of India"
                  value={formData.bankName}
                  onChange={(e) => setFormData({ ...formData, bankName: e.target.value })}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Account Number (As per Bank Passbook) *
                  </label>
                  <input
                    type="password"
                    required
                    value={formData.accountNumber}
                    onChange={(e) => setFormData({ ...formData, accountNumber: e.target.value })}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Confirm Account Number *
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.confirmAccountNumber}
                    onChange={(e) =>
                      setFormData({ ...formData, confirmAccountNumber: e.target.value })
                    }
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    IFSC Code *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. ICIC0001234"
                    value={formData.ifsc}
                    onChange={(e) => setFormData({ ...formData, ifsc: e.target.value.toUpperCase() })}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono uppercase"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Branch Name
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Indiranagar Branch"
                    value={formData.branchName}
                    onChange={(e) => setFormData({ ...formData, branchName: e.target.value })}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Account Type
                  </label>
                  <select
                    value={formData.accountType}
                    onChange={(e) =>
                      setFormData({ ...formData, accountType: e.target.value as BankAccountType })
                    }
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  >
                    <option value="Savings">Savings</option>
                    <option value="Current">Current</option>
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsRequestModalOpen(false)}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
                >
                  {submitting ? 'Saving...' : hasBankDetails ? 'Save Bank Details' : 'Add Bank Details'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
