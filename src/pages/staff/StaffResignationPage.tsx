/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ArrowRight,
  CheckCircle,
  Clock,
  FileText,
  FileWarning,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { RejoinRequest, ResignationRequest, ResignationRevoke, ResignationStatus, StaffDocument } from '../../types';
import { DocumentList } from '../../components/staff/DocumentList';
import { DocumentUpload } from '../../components/staff/DocumentUpload';
import { ResignationImportantNoteModal } from '../../components/staff/ResignationImportantNoteModal';
import {
  getCompanySettings,
  listRejoinRequests,
  listResignationRequests,
  listResignationRevokes,
  listStaffDocuments,
  requestResignationRevoke,
  submitRejoinRequest,
  submitResignation,
  withdrawResignation,
  withdrawResignationRevoke,
} from '../../lib/api';
import { useAuth } from '../../lib/authContext';
import { formatKolkataDate, formatKolkataDateTime } from '../../lib/payrollCalculator';
import {
  DEFAULT_REJOIN_COOLDOWN_DAYS,
  EXIT_DOCUMENT_TYPES,
  formatNoticeCountdown,
  getEffectiveLwd,
  getExitDocsWindowState,
  getRejoinEligibility,
  getTodayIst,
  isPostExitStaff,
} from '../../lib/resignationUtils';

const statusLabels: Record<ResignationStatus, string> = {
  PENDING_HR: 'Pending HR Review',
  PENDING_CEO: 'Pending CEO Approval',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  WITHDRAWN: 'Withdrawn',
  REVOKED: 'Revoked',
};

const statusStyles: Record<ResignationStatus, string> = {
  PENDING_HR: 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
  PENDING_CEO: 'bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300',
  APPROVED: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
  REJECTED: 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300',
  WITHDRAWN: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400',
  REVOKED: 'bg-violet-50 text-violet-700 dark:bg-violet-950/40 dark:text-violet-300',
};

function stepState(
  request: ResignationRequest,
  step: 'SUBMIT' | 'HR' | 'CEO'
): 'done' | 'active' | 'pending' | 'rejected' {
  if (request.status === 'REJECTED') {
    if (step === 'SUBMIT') return 'done';
    if (step === request.rejectionStage) return 'rejected';
    return 'pending';
  }
  if (request.status === 'WITHDRAWN') return 'pending';
  if (request.status === 'APPROVED') return 'done';
  if (step === 'SUBMIT') return 'done';
  if (request.status === 'PENDING_HR') return step === 'HR' ? 'active' : 'pending';
  if (request.status === 'PENDING_CEO') return step === 'CEO' ? 'active' : 'done';
  return 'pending';
}

export const StaffResignationPage: React.FC = () => {
  const { staffProfile, refreshStaffProfile } = useAuth();
  const [requests, setRequests] = useState<ResignationRequest[]>([]);
  const [exitDocs, setExitDocs] = useState<StaffDocument[]>([]);
  const [revokeList, setRevokeList] = useState<ResignationRevoke[]>([]);
  const [rejoinList, setRejoinList] = useState<RejoinRequest[]>([]);
  const [cooldownDays, setCooldownDays] = useState<number>(DEFAULT_REJOIN_COOLDOWN_DAYS);
  const [loading, setLoading] = useState<boolean>(true);

  // Resignation submit modal
  const [isSubmitOpen, setIsSubmitOpen] = useState<boolean>(false);
  const [lastWorkingDate, setLastWorkingDate] = useState<string>(() => getTodayIst());
  const [reason, setReason] = useState<string>('');
  const [letterDocId, setLetterDocId] = useState<string | null>(null);
  const [letterFileName, setLetterFileName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<boolean>(false);
  const [withdrawingId, setWithdrawingId] = useState<string | null>(null);

  // Revoke request modal state
  const [revokeOpen, setRevokeOpen] = useState<boolean>(false);
  const [revokeReason, setRevokeReason] = useState<string>('');
  const [revokeError, setRevokeError] = useState<string | null>(null);
  const [revokeSaving, setRevokeSaving] = useState<boolean>(false);

  // Rejoin request form
  const [rejoinOpen, setRejoinOpen] = useState<boolean>(false);
  const [rejoinJoinDate, setRejoinJoinDate] = useState<string>(() => getTodayIst());
  const [rejoinReason, setRejoinReason] = useState<string>('');
  const [rejoinError, setRejoinError] = useState<string | null>(null);
  const [rejoinSaving, setRejoinSaving] = useState<boolean>(false);

  // Important note popup (manual reopen)
  const [importantNoteOpen, setImportantNoteOpen] = useState<boolean>(false);

  const todayIst = getTodayIst();

  useEffect(() => {
    if (staffProfile) void loadAll();
  }, [staffProfile?.id]);

  async function loadAll() {
    if (!staffProfile) return;
    setLoading(true);
    try {
      const [loadedResignations, loadedDocs, loadedRejoins, loadedRevokes, settings] = await Promise.all([
        listResignationRequests(staffProfile.id),
        listStaffDocuments(staffProfile.id).catch(() => []),
        listRejoinRequests(staffProfile.id).catch(() => []),
        listResignationRevokes(staffProfile.id).catch(() => []),
        getCompanySettings().catch(() => null),
      ]);
      setRequests(loadedResignations);
      setExitDocs(loadedDocs.filter((d) => EXIT_DOCUMENT_TYPES.includes(d.documentType)));
      setRejoinList(loadedRejoins);
      setRevokeList(loadedRevokes);
      if (settings && typeof settings.rejoinCooldownDays === 'number') {
        setCooldownDays(settings.rejoinCooldownDays);
      }
    } catch (err) {
      console.warn('Error loading resignation data:', err);
    } finally {
      setLoading(false);
    }
  }

  async function refreshStatus() {
    await refreshStaffProfile();
    await loadAll();
  }

  const pendingRequest = requests.find(
    (r) => r.status === 'PENDING_HR' || r.status === 'PENDING_CEO'
  );
  const approvedRequest = requests.find((r) => r.status === 'APPROVED') || null;
  const activeFocusRequest = pendingRequest || approvedRequest;
  const postExit = isPostExitStaff(staffProfile, approvedRequest, todayIst);
  const effectiveLwd = getEffectiveLwd(activeFocusRequest, staffProfile);
  const docsWindow = approvedRequest ? getExitDocsWindowState(approvedRequest.exitDocsExpiresAt) : null;
  const rejoinEligibility = getRejoinEligibility(effectiveLwd, cooldownDays, todayIst);
  const pendingRejoin = rejoinList.find((r) => r.status === 'PENDING_HR' || r.status === 'PENDING_CEO');
  const pendingRevoke = approvedRequest
    ? revokeList.find((rv) => rv.resignationId === approvedRequest.id && (rv.status === 'PENDING_HR' || rv.status === 'PENDING_CEO'))
    : undefined;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await submitResignation({
        lastWorkingDate,
        reason: reason.trim(),
        letterDocumentId: letterDocId ?? undefined,
      });
      setIsSubmitOpen(false);
      setReason('');
      setLetterDocId(null);
      setLetterFileName(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit resignation.');
    } finally {
      setSaving(false);
    }
  }

  async function handleWithdraw(request: ResignationRequest) {
    if (!window.confirm('Withdraw this resignation request?')) return;
    setWithdrawingId(request.id);
    try {
      await withdrawResignation(request.id);
      await loadAll();
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Failed to withdraw resignation.');
    } finally {
      setWithdrawingId(null);
    }
  }

  async function handleSubmitRevoke(e: React.FormEvent) {
    e.preventDefault();
    if (!approvedRequest) return;
    if (!revokeReason.trim()) {
      setRevokeError('Please share why you would like to revoke your resignation.');
      return;
    }
    setRevokeSaving(true);
    setRevokeError(null);
    try {
      await requestResignationRevoke(approvedRequest.id, revokeReason.trim());
      setRevokeOpen(false);
      setRevokeReason('');
      await loadAll();
    } catch (err) {
      setRevokeError(err instanceof Error ? err.message : 'Failed to request resignation revoke.');
    } finally {
      setRevokeSaving(false);
    }
  }

  async function handleWithdrawRevoke(revokeId: string) {
    if (!window.confirm('Withdraw this pending revoke request?')) return;
    try {
      await withdrawResignationRevoke(revokeId);
      await loadAll();
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Failed to withdraw revoke request.');
    }
  }

  async function handleSubmitRejoin(e: React.FormEvent) {
    e.preventDefault();
    if (!rejoinReason.trim()) {
      setRejoinError('Please enter a brief message for HR & CEO.');
      return;
    }
    setRejoinSaving(true);
    setRejoinError(null);
    try {
      await submitRejoinRequest(rejoinJoinDate, rejoinReason.trim());
      setRejoinOpen(false);
      setRejoinReason('');
      await loadAll();
    } catch (err) {
      setRejoinError(err instanceof Error ? err.message : 'Failed to submit rejoin request.');
    } finally {
      setRejoinSaving(false);
    }
  }

  if (!staffProfile) {
    return (
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-8 text-center text-sm text-slate-500">
        No staff profile is linked to this account.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {postExit ? 'Exit Documents & Rejoin' : 'My Resignation & Exit'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {postExit
              ? 'Your employment has ended. Access your exit documents (within 5 days post-LWD), Salary Slips, Terms & Policies, or request to rejoin.'
              : 'Track your Last Working Date (HR → CEO approval), exit documents, and status.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => void refreshStatus()}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          {!postExit && (
            <button
              onClick={() => {
                setError(null);
                setLastWorkingDate(getTodayIst());
                setReason('');
                setIsSubmitOpen(true);
              }}
              disabled={Boolean(pendingRequest)}
              className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg disabled:opacity-50"
            >
              <FileWarning className="w-3.5 h-3.5" />
              <span>Submit Resignation</span>
            </button>
          )}
        </div>
      </div>

      {/* Post-Exit Notice Banner */}
      {postExit && (
        <div className="p-4 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 flex items-start gap-3 text-xs">
          <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold text-amber-900 dark:text-amber-200">
              Post-Exit Access Mode
              {effectiveLwd ? ` · Last Working Date: ${formatKolkataDate(effectiveLwd)}` : ''}
            </div>
            <p className="text-amber-800 dark:text-amber-300 mt-0.5">
              Attendance, leave, expense claims, and points are disabled after your Last Working Date. You can still access your Exit Documents (during the 5-day download window), Salary Slips, Terms &amp; Policies, and Rejoin Request.
            </p>
          </div>
        </div>
      )}

      {/* Active / Approved LWD & Approval Chain */}
      {activeFocusRequest ? (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {activeFocusRequest.status === 'APPROVED' ? 'Confirmed Exit Details' : 'Current Resignation Request'}
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                {effectiveLwd && (
                  <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                    {formatNoticeCountdown(effectiveLwd, todayIst)}
                  </span>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {activeFocusRequest.status === 'APPROVED' && (
                <button
                  type="button"
                  onClick={() => setImportantNoteOpen(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-colors"
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  Important Note
                </button>
              )}
              <span className={`px-2 py-0.5 rounded text-[11px] font-medium ${statusStyles[activeFocusRequest.status]}`}>
                {statusLabels[activeFocusRequest.status]}
              </span>
            </div>
          </div>

          {/* 3-stage LWD cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
              <div className="text-[10px] uppercase text-slate-400">Your Requested LWD</div>
              <div className="font-mono font-bold mt-0.5">
                {formatKolkataDate(activeFocusRequest.proposedLwd || activeFocusRequest.lastWorkingDate)}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900">
              <div className="text-[10px] uppercase text-amber-700 dark:text-amber-300">HR Proposed LWD</div>
              <div className="font-mono font-bold mt-0.5">
                {activeFocusRequest.hrApprovedLwd
                  ? formatKolkataDate(activeFocusRequest.hrApprovedLwd)
                  : 'Pending HR'}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900">
              <div className="text-[10px] uppercase text-emerald-700 dark:text-emerald-300">CEO Confirmed Final LWD</div>
              <div className="font-mono font-bold mt-0.5">
                {activeFocusRequest.finalLwd
                  ? formatKolkataDate(activeFocusRequest.finalLwd)
                  : 'Pending CEO'}
              </div>
            </div>
          </div>

          {activeFocusRequest.lwdChangeReason && (
            <div className="text-[11px] text-indigo-700 dark:text-indigo-300 bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900 rounded-lg px-3 py-2">
              <strong>LWD Note:</strong> {activeFocusRequest.lwdChangeReason}
            </div>
          )}

          {/* Approval Steps */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            {([
              { key: 'SUBMIT', title: 'Submitted', detail: activeFocusRequest.requestedByEmail },
              {
                key: 'HR',
                title: 'HR Review',
                detail: activeFocusRequest.hrReviewedBy
                  ? `${activeFocusRequest.hrReviewedBy}${activeFocusRequest.hrNote ? ` · ${activeFocusRequest.hrNote}` : ''}`
                  : 'Awaiting HR',
              },
              {
                key: 'CEO',
                title: 'CEO Confirmation',
                detail: activeFocusRequest.ceoReviewedBy
                  ? `${activeFocusRequest.ceoReviewedBy}${activeFocusRequest.ceoNote ? ` · ${activeFocusRequest.ceoNote}` : ''}`
                  : 'Awaiting CEO',
              },
            ] as const).map((step) => {
              const state = stepState(activeFocusRequest, step.key);
              const styles =
                state === 'done'
                  ? 'border-emerald-200 bg-emerald-50 dark:bg-emerald-950/30'
                  : state === 'active'
                  ? 'border-amber-200 bg-amber-50 dark:bg-amber-950/30'
                  : state === 'rejected'
                  ? 'border-red-200 bg-red-50 dark:bg-red-950/30'
                  : 'border-slate-200 bg-slate-50 dark:bg-slate-800/40';
              return (
                <div key={step.key} className={`p-3 rounded-lg border ${styles}`}>
                  <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                    {state === 'done' ? (
                      <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />
                    ) : state === 'rejected' ? (
                      <XCircle className="w-3.5 h-3.5 text-red-600" />
                    ) : (
                      <Clock className="w-3.5 h-3.5 text-amber-600" />
                    )}
                    <span>{step.title}</span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1 break-words">{step.detail}</div>
                </div>
              );
            })}
          </div>

          {pendingRequest && (
            <div className="flex justify-end">
              <button
                onClick={() => void handleWithdraw(pendingRequest)}
                disabled={withdrawingId === pendingRequest.id}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-600 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 disabled:opacity-50"
              >
                <XCircle className="w-3.5 h-3.5" />
                <span>{withdrawingId === pendingRequest.id ? 'Withdrawing...' : 'Withdraw Request'}</span>
              </button>
            </div>
          )}

          {approvedRequest && (
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
              {pendingRevoke ? (
                <div className="p-3 rounded-lg bg-violet-50/70 dark:bg-violet-950/30 border border-violet-200 dark:border-violet-800 text-xs flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-violet-900 dark:text-violet-200">
                      Revoke Request Pending ({pendingRevoke.status === 'PENDING_HR' ? 'Awaiting HR' : 'Awaiting CEO'})
                    </div>
                    <div className="text-[11px] text-violet-700 dark:text-violet-300 mt-0.5">
                      Reason: {pendingRevoke.reason}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleWithdrawRevoke(pendingRevoke.id)}
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-violet-300 dark:border-violet-700 text-[11px] font-semibold text-violet-700 dark:text-violet-300 hover:bg-violet-100"
                  >
                    Withdraw Revoke
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500">
                    Changed your mind? Request to revoke this approved resignation (HR → CEO approval).
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setRevokeError(null);
                      setRevokeOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-violet-600 hover:bg-violet-700"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Request Revoke</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 text-center text-xs text-slate-500">
          {postExit
            ? 'Your exit record is finalized. See your documents and rejoin options below.'
            : 'No pending resignation. Use Submit Resignation when you are ready.'}
        </div>
      )}

      {/* 5-Day Exit Documents Card */}
      {(approvedRequest || exitDocs.length > 0 || postExit) && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <FileText className="w-4 h-4 text-indigo-600" />
                <span>Exit Documents (Experience Letter, Relieving, FnF, Slips)</span>
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Available to download for 5 days after your confirmed Last Working Date. After the window ends, your account automatically moves to Inactive and login is disabled (HR &amp; CEO retain your records).
              </p>
            </div>
            {docsWindow && (
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                  docsWindow.isExpired
                    ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                    : 'bg-sky-100 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300'
                }`}
              >
                <Clock className="w-3.5 h-3.5" />
                {docsWindow.label}
              </span>
            )}
          </div>

          {docsWindow?.isExpired ? (
            <div className="p-4 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300">
              Your 5-day exit document download window ended on{' '}
              <strong>
                {approvedRequest?.exitDocsExpiresAt
                  ? formatKolkataDateTime(approvedRequest.exitDocsExpiresAt)
                  : 'the expiry date'}
              </strong>
              . Please contact Topclues Solutions HR to request a fresh copy or reopen access.
            </div>
          ) : (
            <DocumentList documents={exitDocs} />
          )}
        </div>
      )}

      {/* Rejoin Request Card (Post-Exit Mode) */}
      {postExit && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <RotateCcw className="w-4 h-4 text-emerald-600" />
                <span>Request to Rejoin</span>
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {pendingRejoin
                  ? `Your rejoin request is currently ${pendingRejoin.status === 'PENDING_HR' ? 'awaiting HR review' : 'awaiting CEO approval'}.`
                  : rejoinEligibility.eligible
                  ? 'You are eligible to submit a rejoin request to HR & CEO.'
                  : `Rejoin requests unlock on ${formatKolkataDate(rejoinEligibility.eligibleDate || '')} (${rejoinEligibility.daysRemaining} day(s) remaining).`}
              </p>
            </div>
            {!pendingRejoin && (
              <button
                type="button"
                disabled={!rejoinEligibility.eligible}
                onClick={() => {
                  setRejoinError(null);
                  setRejoinOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Rejoin Request</span>
              </button>
            )}
          </div>

          {rejoinList.length > 0 && (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 border-t border-slate-100 dark:border-slate-800 text-xs">
              {rejoinList.map((req) => (
                <div key={req.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold">Join Date: {formatKolkataDate(req.requestedJoinDate)}</span>
                    <span className="text-slate-500 ml-2">{req.reason}</span>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px] font-medium">
                    {req.status.replace(/_/g, ' ')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Resignation History */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Resignation History</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs whitespace-nowrap">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-3 px-4 font-semibold">Submitted</th>
                <th className="py-3 px-4 font-semibold">Last Working Date</th>
                <th className="py-3 px-4 font-semibold">Reason</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold">Decision</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {!loading && requests.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400">
                    No resignation history.
                  </td>
                </tr>
              ) : (
                requests.map((request) => (
                  <tr key={request.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 text-[11px] font-mono">{formatKolkataDate(request.submittedAt)}</td>
                    <td className="py-3 px-4 text-[11px] font-mono">
                      {formatKolkataDate(getEffectiveLwd(request) || request.lastWorkingDate)}
                    </td>
                    <td className="py-3 px-4 max-w-[240px] whitespace-normal text-slate-600 dark:text-slate-400">
                      {request.reason}
                    </td>
                    <td className="py-3 px-4">
                      <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-medium ${statusStyles[request.status]}`}>
                        {statusLabels[request.status]}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-[11px] text-slate-500">
                      {request.rejectionNote
                        ? `${request.rejectionStage}: ${request.rejectionNote}`
                        : request.ceoReviewedBy || request.hrReviewedBy || '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Submit Resignation Modal */}
      {isSubmitOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Submit Resignation</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                HR &amp; CEO will review and confirm your final Last Working Date. After LWD, you will have 5 days to download exit documents.
              </p>
            </div>
            {error && (
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                {error}
              </div>
            )}
            <form onSubmit={handleSubmit} className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Requested Last Working Date *
                </label>
                <input
                  type="date"
                  required
                  min={getTodayIst()}
                  value={lastWorkingDate}
                  onChange={(e) => setLastWorkingDate(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Reason *</label>
                <textarea
                  rows={3}
                  required
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Reason for resignation"
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Resignation Letter (Optional)
                </label>
                <DocumentUpload
                  staffId={staffProfile.id}
                  documentType="RESIGNATION_LETTER"
                  uploadedBy={staffProfile.googleEmail}
                  label={
                    letterFileName
                      ? `Uploaded: ${letterFileName}`
                      : 'Attach Resignation Letter (PDF/DOC/IMG, max 5MB)'
                  }
                  onUploaded={(doc) => {
                    setLetterDocId(doc.id);
                    setLetterFileName(doc.fileName);
                  }}
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsSubmitOpen(false)}
                  className="px-3.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || !reason.trim()}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg disabled:opacity-50"
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                  <span>{saving ? 'Submitting...' : 'Submit for HR Review'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Request Revoke Modal */}
      {revokeOpen && approvedRequest && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl p-6 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Request Resignation Revoke</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Goes through HR review → CEO final approval. Once approved, full Active portal access is restored.
              </p>
            </div>
            {revokeError && (
              <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                {revokeError}
              </div>
            )}
            <form onSubmit={handleSubmitRevoke} className="space-y-3 text-xs">
              <div>
                <label className="block font-medium mb-1">Reason for Revoking *</label>
                <textarea
                  rows={3}
                  required
                  value={revokeReason}
                  onChange={(e) => setRevokeReason(e.target.value)}
                  placeholder="Share why you'd like to cancel your resignation..."
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRevokeOpen(false)}
                  className="px-3.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={revokeSaving}
                  className="px-3.5 py-1.5 text-xs font-semibold text-white bg-violet-600 hover:bg-violet-700 rounded-lg disabled:opacity-50"
                >
                  {revokeSaving ? 'Submitting...' : 'Submit for HR Review'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Rejoin Request Modal */}
      {rejoinOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl p-6 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Submit Rejoin Request</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Your request will be reviewed by HR and confirmed by the CEO.
              </p>
            </div>
            {rejoinError && (
              <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                {rejoinError}
              </div>
            )}
            <form onSubmit={handleSubmitRejoin} className="space-y-3 text-xs">
              <div>
                <label className="block font-medium mb-1">Preferred Rejoin Date *</label>
                <input
                  type="date"
                  required
                  min={getTodayIst()}
                  value={rejoinJoinDate}
                  onChange={(e) => setRejoinJoinDate(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Message / Reason *</label>
                <textarea
                  rows={3}
                  required
                  value={rejoinReason}
                  onChange={(e) => setRejoinReason(e.target.value)}
                  placeholder="Share why you'd like to rejoin..."
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRejoinOpen(false)}
                  className="px-3.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={rejoinSaving}
                  className="px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-50"
                >
                  {rejoinSaving ? 'Submitting...' : 'Submit Request'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {approvedRequest && (
        <ResignationImportantNoteModal
          open={importantNoteOpen}
          lastWorkingDate={getEffectiveLwd(approvedRequest, staffProfile)}
          onClose={() => setImportantNoteOpen(false)}
        />
      )}
    </div>
  );
};
