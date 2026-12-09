/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { CheckCircle2, LogOut, ScrollText } from 'lucide-react';
import React, { useState } from 'react';
import { acceptTermsVersion } from '../../lib/api';
import { logAuditEvent } from '../../lib/auditLogger';
import { useAuth } from '../../lib/authContext';
import { formatKolkataDate } from '../../lib/payrollCalculator';
import type { TermsVersion } from '../../types';

interface TermsAcceptanceGateProps {
  terms: TermsVersion;
  isRevision: boolean;
  onAccepted: () => void;
}

export const TermsAcceptanceGate: React.FC<TermsAcceptanceGateProps> = ({
  terms,
  isRevision,
  onAccepted,
}) => {
  const { staffProfile, userProfile, refreshStaffProfile, signOutUser } = useAuth();
  const [agreed, setAgreed] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string>('');

  async function handleAccept(e: React.FormEvent) {
    e.preventDefault();
    if (!agreed || !staffProfile?.id || submitting) return;

    setSubmitting(true);
    setError('');
    try {
      await acceptTermsVersion({
        staffId: staffProfile.id,
        termsVersionId: terms.id,
        versionNumber: terms.versionNumber,
      });

      await logAuditEvent({
        action: 'TERMS_ACCEPTED',
        entityType: 'TERMS',
        entityId: terms.id,
        actorUid: userProfile?.uid || staffProfile.id,
        actorEmail: userProfile?.email || staffProfile.googleEmail,
        actorRole: 'STAFF',
        details: `${staffProfile.fullName} (${staffProfile.employeeCode}) accepted Terms & Conditions v${terms.versionNumber}.`,
      }).catch(() => {});

      await refreshStaffProfile();
      onAccepted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record Terms & Conditions acceptance.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-100 dark:bg-slate-950 flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-3xl bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-6 py-5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4 bg-slate-50/70 dark:bg-slate-900">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <ScrollText className="w-5 h-5" />
            </div>
            <div>
              <span className="inline-block px-2 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 mb-1">
                {isRevision ? 'Revised Terms & Conditions' : 'Action Required — First Login'}
              </span>
              <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                {terms.title}
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Version {terms.versionNumber} · Effective Date: {formatKolkataDate(terms.effectiveDate)}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => signOutUser()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>

        <div className="px-6 py-3 bg-indigo-50/70 dark:bg-indigo-950/30 border-b border-indigo-100 dark:border-indigo-900/50 text-xs text-indigo-900 dark:text-indigo-200">
          {isRevision
            ? 'Our Terms & Conditions have been updated. Please review and accept the revised version to continue using the Staff Portal.'
            : 'Welcome to the Topclues Staff Portal. Please review and accept the Terms & Conditions below before accessing your portal.'}
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed font-sans">
          {terms.content}
        </div>

        <form
          onSubmit={handleAccept}
          className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 space-y-3"
        >
          {error && (
            <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span>
              I, <strong>{staffProfile?.fullName || userProfile?.displayName}</strong>, have read, understood, and agree to the{' '}
              <strong>Terms & Conditions (Version {terms.versionNumber})</strong>.
            </span>
          </label>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={!agreed || submitting}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              <CheckCircle2 className="w-4 h-4" />
              {submitting ? 'Recording Acceptance...' : 'Accept & Continue to Portal'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
