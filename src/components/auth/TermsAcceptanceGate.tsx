/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { CheckCircle2, Clock, LogOut, ScrollText } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { InteractiveTermsViewer } from '../terms/InteractiveTermsViewer';
import { TermsExplainerVideo } from '../terms/TermsExplainerVideo';
import { acceptTermsVersion } from '../../lib/api';
import { logAuditEvent } from '../../lib/auditLogger';
import { useAuth } from '../../lib/authContext';
import { formatKolkataDate } from '../../lib/payrollCalculator';
import type { TermsVersion } from '../../types';

const MIN_READING_SECONDS = 15;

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
  const [hasScrolledToBottom, setHasScrolledToBottom] = useState<boolean>(false);
  const [scrollPercent, setScrollPercent] = useState<number>(0);
  const [secondsRemaining, setSecondsRemaining] = useState<number>(MIN_READING_SECONDS);
  const [agreedPayroll, setAgreedPayroll] = useState<boolean>(false);
  const [agreedDiscipline, setAgreedDiscipline] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string>('');

  const contentRef = useRef<HTMLDivElement | null>(null);
  const openedAtRef = useRef<number>(Date.now());

  const evaluateScroll = useCallback(() => {
    const el = contentRef.current;
    if (!el) return;
    const maxScroll = el.scrollHeight - el.clientHeight;
    if (maxScroll <= 16) {
      setScrollPercent(100);
      setHasScrolledToBottom(true);
      return;
    }
    const pct = Math.min(100, Math.round((el.scrollTop / maxScroll) * 100));
    setScrollPercent((prev) => Math.max(prev, pct));
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 16) {
      setHasScrolledToBottom(true);
      setScrollPercent(100);
    }
  }, []);

  useEffect(() => {
    openedAtRef.current = Date.now();
    setHasScrolledToBottom(false);
    setScrollPercent(0);
    setSecondsRemaining(MIN_READING_SECONDS);
    setAgreedPayroll(false);
    setAgreedDiscipline(false);

    const frame = window.requestAnimationFrame(evaluateScroll);
    window.addEventListener('resize', evaluateScroll);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', evaluateScroll);
    };
  }, [terms.id, terms.content, evaluateScroll]);

  useEffect(() => {
    if (secondsRemaining <= 0) return;
    const timer = window.setInterval(() => {
      setSecondsRemaining((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [secondsRemaining]);

  const canAcknowledge = hasScrolledToBottom && secondsRemaining === 0;
  const canSubmit = canAcknowledge && agreedPayroll && agreedDiscipline && !submitting;

  async function handleAccept(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit || !staffProfile?.id) return;

    setSubmitting(true);
    setError('');
    try {
      const readingDurationSeconds = Math.max(
        MIN_READING_SECONDS,
        Math.round((Date.now() - openedAtRef.current) / 1000)
      );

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
        details: {
          staffId: staffProfile.id,
          employeeCode: staffProfile.employeeCode,
          versionNumber: terms.versionNumber,
          readingDurationSeconds,
        },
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
    <div className="min-h-screen bg-slate-100 dark:bg-slate-950 flex items-center justify-center p-2 sm:p-6">
      <div className="w-full max-w-3xl bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden flex flex-col max-h-[95vh] sm:max-h-[90vh]">
        <div className="px-4 sm:px-6 py-4 sm:py-5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 bg-slate-50/70 dark:bg-slate-900">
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

        <div className="px-4 sm:px-6 py-3 bg-indigo-50/70 dark:bg-indigo-950/30 border-b border-indigo-100 dark:border-indigo-900/50 flex flex-wrap items-center justify-between gap-2 text-xs text-indigo-900 dark:text-indigo-200">
          <span>
            {isRevision
              ? 'Our Terms & Conditions have been updated. Please read all sections to the bottom before accepting.'
              : 'Welcome to the Topclues Staff Portal. Please read all sections to the bottom before accepting.'}
          </span>
          <span className="font-mono text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
            Read: {scrollPercent}%
          </span>
        </div>

        {/* Reading Progress Bar */}
        <div className="h-1 w-full bg-slate-200 dark:bg-slate-800 shrink-0">
          <div
            className="h-full bg-indigo-600 transition-all duration-150"
            style={{ width: `${scrollPercent}%` }}
          />
        </div>

        <div
          ref={contentRef}
          onScroll={evaluateScroll}
          className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 sm:py-5 space-y-5"
        >
          <TermsExplainerVideo
            variant="inline"
            collapsible
            defaultExpanded
            onToggle={evaluateScroll}
          />
          <InteractiveTermsViewer content={terms.content} />
        </div>

        <form
          onSubmit={handleAccept}
          className="px-4 sm:px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 space-y-3"
        >
          {error && (
            <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {!canAcknowledge && (
            <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 text-[11px] text-amber-900 dark:text-amber-200">
              <span>
                {!hasScrolledToBottom
                  ? 'Please scroll to the bottom of the Terms & Conditions to unlock acceptance.'
                  : 'Thank you for scrolling through all sections.'}
              </span>
              {secondsRemaining > 0 && (
                <span className="inline-flex items-center gap-1 font-mono font-semibold">
                  <Clock className="w-3.5 h-3.5" />
                  {secondsRemaining}s remaining
                </span>
              )}
            </div>
          )}

          <div className="space-y-2">
            <label
              className={`flex items-start gap-2.5 text-xs select-none ${
                canAcknowledge
                  ? 'text-slate-700 dark:text-slate-300 cursor-pointer'
                  : 'text-slate-400 dark:text-slate-500 cursor-not-allowed'
              }`}
            >
              <input
                type="checkbox"
                disabled={!canAcknowledge}
                checked={agreedPayroll}
                onChange={(e) => setAgreedPayroll(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 disabled:opacity-50"
              />
              <span>
                I, <strong>{staffProfile?.fullName || userProfile?.displayName}</strong>, have read and understood the{' '}
                <strong>Payroll, Leave, Attendance &amp; Expense Policy</strong>.
              </span>
            </label>

            <label
              className={`flex items-start gap-2.5 text-xs select-none ${
                canAcknowledge
                  ? 'text-slate-700 dark:text-slate-300 cursor-pointer'
                  : 'text-slate-400 dark:text-slate-500 cursor-not-allowed'
              }`}
            >
              <input
                type="checkbox"
                disabled={!canAcknowledge}
                checked={agreedDiscipline}
                onChange={(e) => setAgreedDiscipline(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 disabled:opacity-50"
              />
              <span>
                I have read and agree to the{' '}
                <strong>Safety, Responsibility, Company Assets, Data Security &amp; Workplace Discipline</strong> rules{' '}
                <strong>(Version {terms.versionNumber})</strong>.
              </span>
            </label>
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="submit"
              disabled={!canSubmit}
              className="w-full sm:w-auto justify-center inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              <CheckCircle2 className="w-4 h-4" />
              {submitting
                ? 'Recording Acceptance...'
                : secondsRemaining > 0
                ? `Please Read (${secondsRemaining}s)`
                : !hasScrolledToBottom
                ? 'Scroll to Bottom to Accept'
                : 'Accept & Continue to Portal'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
