/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ArrowRight,
  CalendarClock,
  CheckCircle,
  Clock,
  FileText,
  FileWarning,
  RefreshCw,
  RotateCcw,
  Search,
  UserPlus,
  XCircle,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import {
  DocumentType,
  RejoinRequest,
  RejoinStatus,
  ResignationRequest,
  ResignationRevoke,
  ResignationRevokeStatus,
  ResignationStatus,
  StaffDocument,
  StaffProfile,
} from '../../types';
import {
  extendExitDocsWindow,
  finalizeExpiredExits,
  getStaffDocumentById,
  listRejoinRequests,
  listResignationRequests,
  listResignationRevokes,
  listStaff,
  listStaffDocuments,
  requestResignationRevoke,
  reviewRejoinRequest,
  reviewResignation,
  reviewResignationRevoke,
  submitResignation,
  withdrawResignationRevoke,
} from '../../lib/api';
import { DocumentList } from '../../components/staff/DocumentList';
import { DocumentUpload } from '../../components/staff/DocumentUpload';
import { useAuth } from '../../lib/authContext';
import { formatKolkataDate, formatKolkataDateTime } from '../../lib/payrollCalculator';
import {
  EXIT_DOCUMENT_LABELS,
  EXIT_DOCUMENT_TYPES,
  formatNoticeCountdown,
  getEffectiveLwd,
  getExitDocsWindowState,
  getTodayIst,
} from '../../lib/resignationUtils';

const statusLabels: Record<ResignationStatus, string> = {
  PENDING_HR: 'Pending HR',
  PENDING_CEO: 'Pending CEO',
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

const revokeStatusLabels: Record<ResignationRevokeStatus, string> = {
  PENDING_HR: 'Pending HR',
  PENDING_CEO: 'Pending CEO',
  APPROVED: 'Revoke Approved',
  REJECTED: 'Rejected',
  WITHDRAWN: 'Withdrawn',
};

const revokeStatusStyles: Record<ResignationRevokeStatus, string> = {
  PENDING_HR: 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
  PENDING_CEO: 'bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300',
  APPROVED: 'bg-violet-50 text-violet-700 dark:bg-violet-950/40 dark:text-violet-300',
  REJECTED: 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300',
  WITHDRAWN: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400',
};

const rejoinStatusLabels: Record<RejoinStatus, string> = {
  PENDING_HR: 'Pending HR',
  PENDING_CEO: 'Pending CEO',
  APPROVED: 'Rejoined',
  REJECTED: 'Rejected',
};

const rejoinStatusStyles: Record<RejoinStatus, string> = {
  PENDING_HR: 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
  PENDING_CEO: 'bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300',
  APPROVED: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
  REJECTED: 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300',
};

export const ResignationRequestsPage: React.FC = () => {
  const { role, staffProfile, userProfile } = useAuth();
  const [view, setView] = useState<'resignations' | 'revokes' | 'rejoin'>('resignations');
  const [requests, setRequests] = useState<ResignationRequest[]>([]);
  const [revokeRequests, setRevokeRequests] = useState<ResignationRevoke[]>([]);
  const [rejoinRequests, setRejoinRequests] = useState<RejoinRequest[]>([]);
  const [staffList, setStaffList] = useState<StaffProfile[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [statusFilter, setStatusFilter] = useState<'ALL' | ResignationStatus>('ALL');
  const [searchTerm, setSearchTerm] = useState<string>('');

  // Review modal state
  const [reviewing, setReviewing] = useState<ResignationRequest | null>(null);
  const [reviewLetterDoc, setReviewLetterDoc] = useState<StaffDocument | null>(null);
  const [exitDocs, setExitDocs] = useState<StaffDocument[]>([]);
  const [exitDocType, setExitDocType] = useState<DocumentType>('EXPERIENCE_LETTER');
  const [exitDocNote, setExitDocNote] = useState<string>('');
  const [reviewLwd, setReviewLwd] = useState<string>('');
  const [reviewLwdReason, setReviewLwdReason] = useState<string>('');
  const [reviewNote, setReviewNote] = useState<string>('');
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [reviewSaving, setReviewSaving] = useState<boolean>(false);

  // Extend window state
  const [extendDays, setExtendDays] = useState<string>('5');
  const [extendReason, setExtendReason] = useState<string>('');
  const [extending, setExtending] = useState<boolean>(false);

  // On-behalf submission modal
  const [isOnBehalfOpen, setIsOnBehalfOpen] = useState<boolean>(false);
  const [onBehalfStaffId, setOnBehalfStaffId] = useState<string>('');
  const [onBehalfDate, setOnBehalfDate] = useState<string>(() => getTodayIst());
  const [onBehalfReason, setOnBehalfReason] = useState<string>('');
  const [onBehalfError, setOnBehalfError] = useState<string | null>(null);
  const [onBehalfSaving, setOnBehalfSaving] = useState<boolean>(false);

  // Revoke request state
  const [revokeReasonInput, setRevokeReasonInput] = useState<string>('');
  const [revokeSubmitting, setRevokeSubmitting] = useState<boolean>(false);
  const [reviewingRevoke, setReviewingRevoke] = useState<ResignationRevoke | null>(null);
  const [revokeReviewNote, setRevokeReviewNote] = useState<string>('');
  const [revokeReviewError, setRevokeReviewError] = useState<string | null>(null);
  const [revokeReviewSaving, setRevokeReviewSaving] = useState<boolean>(false);

  // Rejoin review modal state
  const [reviewingRejoin, setReviewingRejoin] = useState<RejoinRequest | null>(null);
  const [rejoinDateInput, setRejoinDateInput] = useState<string>('');
  const [rejoinNoteInput, setRejoinNoteInput] = useState<string>('');
  const [rejoinError, setRejoinError] = useState<string | null>(null);
  const [rejoinSaving, setRejoinSaving] = useState<boolean>(false);

  const todayIst = getTodayIst();
  const actorEmail = userProfile?.email || staffProfile?.googleEmail || 'hr@topclues.in';

  useEffect(() => {
    void loadRequests();
  }, []);

  useEffect(() => {
    if (!reviewing) {
      setReviewLetterDoc(null);
      setExitDocs([]);
      return;
    }
    if (reviewing.letterDocumentId) {
      getStaffDocumentById(reviewing.letterDocumentId)
        .then(setReviewLetterDoc)
        .catch(() => setReviewLetterDoc(null));
    } else {
      setReviewLetterDoc(null);
    }

    if (reviewing.status === 'APPROVED' || reviewing.status === 'PENDING_CEO') {
      listStaffDocuments(reviewing.staffId)
        .then((docs) => setExitDocs(docs.filter((d) => EXIT_DOCUMENT_TYPES.includes(d.documentType))))
        .catch(() => setExitDocs([]));
    } else {
      setExitDocs([]);
    }
  }, [reviewing?.id, reviewing?.staffId, reviewing?.status, reviewing?.letterDocumentId]);

  async function loadRequests() {
    setLoading(true);
    try {
      await finalizeExpiredExits().catch(() => undefined);
      const [loadedRequests, loadedStaff, loadedRejoins, loadedRevokes] = await Promise.all([
        listResignationRequests(),
        listStaff(),
        listRejoinRequests().catch(() => []),
        listResignationRevokes().catch(() => []),
      ]);
      setRequests(loadedRequests);
      setStaffList(loadedStaff);
      setRejoinRequests(loadedRejoins);
      setRevokeRequests(loadedRevokes);
    } catch (err) {
      console.warn('Error loading resignation requests:', err);
    } finally {
      setLoading(false);
    }
  }

  const staffById = useMemo(() => new Map(staffList.map((m) => [m.id, m])), [staffList]);
  const activeStaff = staffList.filter((member) => member.status === 'Active');

  const filtered = requests.filter((request) => {
    const staff = staffById.get(request.staffId);
    const haystack = `${staff?.fullName || ''} ${staff?.employeeCode || ''} ${request.reason}`.toLowerCase();
    const matchesSearch = !searchTerm || haystack.includes(searchTerm.toLowerCase());
    const matchesStatus = statusFilter === 'ALL' || request.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  function canAct(request: ResignationRequest): boolean {
    if (staffProfile && request.staffId === staffProfile.id) return false;
    if (request.status === 'PENDING_HR') return role === 'HR';
    if (request.status === 'PENDING_CEO') return role === 'SUPER_ADMIN';
    return false;
  }

  function canActRejoin(request: RejoinRequest): boolean {
    if (request.status === 'PENDING_HR') return role === 'HR';
    if (request.status === 'PENDING_CEO') return role === 'SUPER_ADMIN';
    return false;
  }

  function canActRevoke(request: ResignationRevoke): boolean {
    if (staffProfile && request.staffId === staffProfile.id) return false;
    if (request.status === 'PENDING_HR') return role === 'HR';
    if (request.status === 'PENDING_CEO') return role === 'SUPER_ADMIN';
    return false;
  }

  async function handleRequestRevoke(resignation: ResignationRequest) {
    if (!revokeReasonInput.trim()) {
      setReviewError('Please enter a reason to request resignation revoke.');
      return;
    }
    setRevokeSubmitting(true);
    setReviewError(null);
    try {
      await requestResignationRevoke(resignation.id, revokeReasonInput.trim());
      setRevokeReasonInput('');
      await loadRequests();
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Failed to submit revoke request.');
    } finally {
      setRevokeSubmitting(false);
    }
  }

  async function handleRevokeDecision(decision: 'APPROVE' | 'REJECT') {
    if (!reviewingRevoke) return;
    if (decision === 'REJECT' && !revokeReviewNote.trim()) {
      setRevokeReviewError('A rejection note is required.');
      return;
    }
    if (decision === 'APPROVE' && reviewingRevoke.status === 'PENDING_CEO') {
      const staffName = staffById.get(reviewingRevoke.staffId)?.fullName || reviewingRevoke.staffId;
      if (!window.confirm(`Final approve revoke for ${staffName}? This will cancel their approved resignation and restore full Active portal access.`)) {
        return;
      }
    }
    setRevokeReviewSaving(true);
    setRevokeReviewError(null);
    try {
      await reviewResignationRevoke(reviewingRevoke.id, decision, revokeReviewNote.trim() || undefined);
      setReviewingRevoke(null);
      await loadRequests();
    } catch (err) {
      setRevokeReviewError(err instanceof Error ? err.message : 'Failed to review revoke request.');
    } finally {
      setRevokeReviewSaving(false);
    }
  }

  async function handleWithdrawRevoke(revokeId: string) {
    if (!window.confirm('Withdraw this pending revoke request?')) return;
    setRevokeReviewSaving(true);
    setRevokeReviewError(null);
    try {
      await withdrawResignationRevoke(revokeId);
      setReviewingRevoke(null);
      await loadRequests();
    } catch (err) {
      setRevokeReviewError(err instanceof Error ? err.message : 'Failed to withdraw revoke request.');
    } finally {
      setRevokeReviewSaving(false);
    }
  }

  function openReview(request: ResignationRequest) {
    setReviewing(request);
    setReviewLwd(getEffectiveLwd(request) || request.lastWorkingDate);
    setReviewLwdReason(request.lwdChangeReason || '');
    setReviewNote('');
    setReviewError(null);
    setExtendDays('5');
    setExtendReason('');
    setRevokeReasonInput('');
  }

  async function handleDecision(decision: 'APPROVE' | 'REJECT') {
    if (!reviewing) return;

    if (decision === 'REJECT' && !reviewNote.trim()) {
      setReviewError('A rejection note is required.');
      return;
    }

    if (decision === 'APPROVE' && !reviewLwd) {
      setReviewError('Please confirm a valid Last Working Date.');
      return;
    }

    const originalLwd = getEffectiveLwd(reviewing);
    const lwdChanged = Boolean(decision === 'APPROVE' && reviewLwd && originalLwd && reviewLwd !== originalLwd);

    if (decision === 'APPROVE' && reviewing.status === 'PENDING_CEO') {
      const confirmed = window.confirm(
        `Confirm final approval for ${staffById.get(reviewing.staffId)?.fullName || 'this staff member'} with Last Working Date ${formatKolkataDate(reviewLwd)}?\n\nPortal access continues until LWD, after which only Exit Documents (5-day download window), Salary Slips, Terms & Conditions, and Rejoin will be available.`
      );
      if (!confirmed) return;
    }

    setReviewSaving(true);
    setReviewError(null);
    try {
      await reviewResignation(
        reviewing.id,
        decision,
        reviewNote.trim() || undefined,
        decision === 'APPROVE' ? reviewLwd : undefined,
        lwdChanged ? reviewLwdReason.trim() || `Adjusted by ${role === 'SUPER_ADMIN' ? 'CEO' : 'HR'}` : undefined
      );
      setReviewing(null);
      await loadRequests();
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Failed to review resignation.');
    } finally {
      setReviewSaving(false);
    }
  }

  async function handleExtendWindow() {
    if (!reviewing) return;
    const days = Number(extendDays);
    if (!Number.isFinite(days) || days < 1 || days > 90) {
      setReviewError('Extension must be between 1 and 90 days.');
      return;
    }
    if (!extendReason.trim()) {
      setReviewError('Enter a reason for extending the download window.');
      return;
    }
    setExtending(true);
    setReviewError(null);
    try {
      const updated = await extendExitDocsWindow(reviewing.id, days, extendReason.trim());
      setReviewing(updated);
      setExtendReason('');
      await loadRequests();
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Failed to extend download window.');
    } finally {
      setExtending(false);
    }
  }

  async function handleSubmitOnBehalf(e: React.FormEvent) {
    e.preventDefault();
    if (!onBehalfStaffId) {
      setOnBehalfError('Select a staff member.');
      return;
    }
    if (!onBehalfReason.trim()) {
      setOnBehalfError('A resignation reason is required.');
      return;
    }

    setOnBehalfSaving(true);
    setOnBehalfError(null);
    try {
      await submitResignation({
        staffId: onBehalfStaffId,
        lastWorkingDate: onBehalfDate,
        reason: onBehalfReason.trim(),
      });
      setIsOnBehalfOpen(false);
      setOnBehalfStaffId('');
      setOnBehalfReason('');
      await loadRequests();
    } catch (err) {
      setOnBehalfError(err instanceof Error ? err.message : 'Failed to submit resignation.');
    } finally {
      setOnBehalfSaving(false);
    }
  }

  async function handleRejoinDecision(decision: 'APPROVE' | 'REJECT') {
    if (!reviewingRejoin) return;
    if (decision === 'REJECT' && !rejoinNoteInput.trim()) {
      setRejoinError('A rejection note is required.');
      return;
    }
    setRejoinSaving(true);
    setRejoinError(null);
    try {
      await reviewRejoinRequest(
        reviewingRejoin.id,
        decision,
        rejoinNoteInput.trim() || undefined,
        decision === 'APPROVE' ? rejoinDateInput || reviewingRejoin.requestedJoinDate : undefined
      );
      setReviewingRejoin(null);
      await loadRequests();
    } catch (err) {
      setRejoinError(err instanceof Error ? err.message : 'Failed to review rejoin request.');
    } finally {
      setRejoinSaving(false);
    }
  }

  const counts = {
    ALL: requests.length,
    PENDING_HR: requests.filter((r) => r.status === 'PENDING_HR').length,
    PENDING_CEO: requests.filter((r) => r.status === 'PENDING_CEO').length,
    APPROVED: requests.filter((r) => r.status === 'APPROVED').length,
    REJECTED: requests.filter((r) => r.status === 'REJECTED').length,
    WITHDRAWN: requests.filter((r) => r.status === 'WITHDRAWN').length,
    REVOKED: requests.filter((r) => r.status === 'REVOKED').length,
  };
  const openRevokeCount = revokeRequests.filter(
    (r) => r.status === 'PENDING_HR' || r.status === 'PENDING_CEO'
  ).length;
  const openRejoinCount = rejoinRequests.filter(
    (r) => r.status === 'PENDING_HR' || r.status === 'PENDING_CEO'
  ).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Resignations & Exit Management
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            HR reviews & proposes Last Working Date (LWD), CEO confirms final LWD. Exit docs stay downloadable for 5 days after LWD.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => void loadRequests()}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            onClick={() => {
              setOnBehalfError(null);
              setIsOnBehalfOpen(true);
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 rounded-lg hover:bg-slate-800"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Submit On Behalf</span>
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setView('resignations')}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
            view === 'resignations'
              ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900 dark:border-slate-100'
              : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
          }`}
        >
          Resignations ({requests.length})
        </button>
        <button
          type="button"
          onClick={() => setView('revokes')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
            view === 'revokes'
              ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900 dark:border-slate-100'
              : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
          }`}
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Revoke Requests</span>
          {openRevokeCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-violet-600 text-white text-[10px] leading-none">
              {openRevokeCount}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setView('rejoin')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
            view === 'rejoin'
              ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900 dark:border-slate-100'
              : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
          }`}
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Rejoin Requests</span>
          {openRejoinCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-indigo-600 text-white text-[10px] leading-none">
              {openRejoinCount}
            </span>
          )}
        </button>
      </div>

      {view === 'resignations' ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
            <div className="relative flex-1 min-w-[200px] sm:min-w-[240px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search by staff, code, or reason..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder-slate-400"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | ResignationStatus)}
              className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300"
            >
              <option value="ALL">All Statuses ({counts.ALL})</option>
              <option value="PENDING_HR">Pending HR ({counts.PENDING_HR})</option>
              <option value="PENDING_CEO">Pending CEO ({counts.PENDING_CEO})</option>
              <option value="APPROVED">Approved ({counts.APPROVED})</option>
              <option value="REVOKED">Revoked ({counts.REVOKED})</option>
              <option value="REJECTED">Rejected ({counts.REJECTED})</option>
              <option value="WITHDRAWN">Withdrawn ({counts.WITHDRAWN})</option>
            </select>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs whitespace-nowrap">
                <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Staff</th>
                    <th className="py-3 px-4 font-semibold">LWD (Confirmed / Proposed)</th>
                    <th className="py-3 px-4 font-semibold">Reason</th>
                    <th className="py-3 px-4 font-semibold">Exit Docs Window</th>
                    <th className="py-3 px-4 font-semibold">Status</th>
                    <th className="py-3 px-4 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filtered.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-400">
                        No resignation requests match the current filters.
                      </td>
                    </tr>
                  ) : (
                    filtered.map((request) => {
                      const staff = staffById.get(request.staffId);
                      const effectiveLwd = getEffectiveLwd(request);
                      const win = request.status === 'APPROVED' ? getExitDocsWindowState(request.exitDocsExpiresAt) : null;
                      const noticeLabel = request.status === 'APPROVED' ? formatNoticeCountdown(effectiveLwd, todayIst) : '';
                      return (
                        <tr key={request.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                          <td className="py-3 px-4">
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {staff?.fullName || request.staffId}
                            </div>
                            <div className="text-[11px] font-mono text-slate-400">
                              {staff?.employeeCode || '—'}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-[11px]">
                            <div className="font-mono font-semibold text-slate-800 dark:text-slate-100">
                              {effectiveLwd ? formatKolkataDate(effectiveLwd) : '—'}
                            </div>
                            {request.proposedLwd && request.proposedLwd !== effectiveLwd && (
                              <div className="text-[10px] text-slate-400">
                                Req: {formatKolkataDate(request.proposedLwd)}
                              </div>
                            )}
                            {noticeLabel && (
                              <div className="text-[10px] text-indigo-600 dark:text-indigo-400">{noticeLabel}</div>
                            )}
                          </td>
                          <td className="py-3 px-4 max-w-[240px] whitespace-normal text-slate-600 dark:text-slate-400">
                            {request.reason}
                          </td>
                          <td className="py-3 px-4 text-[11px]">
                            {win ? (
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-medium ${
                                  win.isExpired
                                    ? 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                                    : 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300'
                                }`}
                              >
                                <Clock className="w-3 h-3" />
                                {win.label}
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-medium ${statusStyles[request.status]}`}>
                              {statusLabels[request.status]}
                            </span>
                            {request.rejectionStage && (
                              <div className="text-[10px] text-slate-400 mt-0.5">Rejected by {request.rejectionStage}</div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button
                              onClick={() => openReview(request)}
                              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                                canAct(request)
                                  ? 'text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/40'
                                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                              }`}
                            >
                              {canAct(request)
                                ? request.status === 'PENDING_HR'
                                  ? 'HR Review / LWD'
                                  : 'CEO Final Approve'
                                : request.status === 'APPROVED'
                                ? role === 'HR'
                                  ? 'Manage Exit Docs'
                                  : 'View Exit Docs'
                                : 'View'}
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
        </>
      ) : view === 'revokes' ? (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs whitespace-nowrap">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-3 px-4 font-semibold">Staff</th>
                  <th className="py-3 px-4 font-semibold">Requested By</th>
                  <th className="py-3 px-4 font-semibold">Reason</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {revokeRequests.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-400">
                      No resignation revoke requests yet.
                    </td>
                  </tr>
                ) : (
                  revokeRequests.map((req) => {
                    const staff = staffById.get(req.staffId);
                    return (
                      <tr key={req.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {staff?.fullName || req.staffId}
                          </div>
                          <div className="text-[11px] font-mono text-slate-400">
                            {staff?.employeeCode || '—'}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-[11px] text-slate-500">
                          {req.initiator === 'SELF' ? 'Self' : 'On behalf'} · {req.requestedByEmail}
                        </td>
                        <td className="py-3 px-4 max-w-[260px] whitespace-normal text-slate-600 dark:text-slate-400">
                          {req.reason}
                        </td>
                        <td className="py-3 px-4">
                          <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-medium ${revokeStatusStyles[req.status]}`}>
                            {revokeStatusLabels[req.status]}
                          </span>
                          {req.rejectionStage && (
                            <div className="text-[10px] text-slate-400 mt-0.5">Rejected by {req.rejectionStage}</div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            onClick={() => {
                              setReviewingRevoke(req);
                              setRevokeReviewNote('');
                              setRevokeReviewError(null);
                            }}
                            className="px-2.5 py-1 text-xs font-medium text-violet-600 hover:bg-violet-50 dark:hover:bg-violet-950/40 rounded"
                          >
                            {canActRevoke(req)
                              ? req.status === 'PENDING_HR'
                                ? 'HR Review'
                                : 'Final Approve'
                              : 'View'}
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
      ) : (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs whitespace-nowrap">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-3 px-4 font-semibold">Staff</th>
                  <th className="py-3 px-4 font-semibold">Requested Join Date</th>
                  <th className="py-3 px-4 font-semibold">Reason</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rejoinRequests.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-400">
                      No rejoin requests submitted yet.
                    </td>
                  </tr>
                ) : (
                  rejoinRequests.map((req) => {
                    const staff = staffById.get(req.staffId);
                    return (
                      <tr key={req.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {staff?.fullName || req.staffId}
                          </div>
                          <div className="text-[11px] font-mono text-slate-400">
                            {staff?.employeeCode || '—'}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px]">
                          {formatKolkataDate(req.requestedJoinDate)}
                        </td>
                        <td className="py-3 px-4 max-w-[260px] whitespace-normal text-slate-600 dark:text-slate-400">
                          {req.reason}
                        </td>
                        <td className="py-3 px-4">
                          <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-medium ${rejoinStatusStyles[req.status]}`}>
                            {rejoinStatusLabels[req.status]}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            onClick={() => {
                              setReviewingRejoin(req);
                              setRejoinDateInput(req.requestedJoinDate);
                              setRejoinNoteInput('');
                              setRejoinError(null);
                            }}
                            className="px-2.5 py-1 text-xs font-medium text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 rounded"
                          >
                            {canActRejoin(req) ? 'Review' : 'View'}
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
      )}

      {/* Resignation Review + Exit Docs Modal */}
      {reviewing && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 w-full max-w-xl rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {canAct(reviewing)
                  ? reviewing.status === 'PENDING_HR'
                    ? 'HR Review & Set Last Working Date'
                    : 'CEO Final Approval & Confirm LWD'
                  : reviewing.status === 'APPROVED'
                  ? 'Exit Details & Documents'
                  : 'Resignation Details'}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {staffById.get(reviewing.staffId)?.fullName || reviewing.staffId} ·{' '}
                {staffById.get(reviewing.staffId)?.employeeCode || ''}
              </p>
            </div>

            {/* LWD Comparison */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                <div className="text-[10px] uppercase text-slate-400">Staff Requested</div>
                <div className="font-mono font-semibold mt-0.5">
                  {formatKolkataDate(reviewing.proposedLwd || reviewing.lastWorkingDate)}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900">
                <div className="text-[10px] uppercase text-amber-700 dark:text-amber-300">HR Proposed</div>
                <div className="font-mono font-semibold mt-0.5">
                  {reviewing.hrApprovedLwd ? formatKolkataDate(reviewing.hrApprovedLwd) : 'Pending'}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900">
                <div className="text-[10px] uppercase text-emerald-700 dark:text-emerald-300">Final Confirmed</div>
                <div className="font-mono font-semibold mt-0.5">
                  {reviewing.finalLwd ? formatKolkataDate(reviewing.finalLwd) : 'Pending CEO'}
                </div>
              </div>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-xs space-y-1">
              <div className="flex justify-between gap-3">
                <span className="text-slate-500">Reason</span>
                <span className="text-right">{reviewing.reason}</span>
              </div>
              {reviewing.lwdChangeReason && (
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500">LWD adjustment note</span>
                  <span className="text-right text-indigo-600 dark:text-indigo-400">{reviewing.lwdChangeReason}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-slate-500">Status</span>
                <span className="font-semibold">{statusLabels[reviewing.status]}</span>
              </div>
              {reviewing.hrReviewedBy && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">HR review</span>
                  <span className="text-right">
                    {reviewing.hrReviewedBy}
                    {reviewing.hrNote ? ` · ${reviewing.hrNote}` : ''}
                  </span>
                </div>
              )}
              {reviewing.ceoReviewedBy && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">CEO approval</span>
                  <span className="text-right">
                    {reviewing.ceoReviewedBy}
                    {reviewing.ceoNote ? ` · ${reviewing.ceoNote}` : ''}
                  </span>
                </div>
              )}
            </div>

            {reviewLetterDoc && (
              <div className="space-y-1.5">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Attached Resignation Letter
                </span>
                <DocumentList documents={[reviewLetterDoc]} />
              </div>
            )}

            {reviewError && (
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                {reviewError}
              </div>
            )}

            {canAct(reviewing) && (
              <div className="space-y-3 text-xs p-3.5 rounded-lg border border-indigo-200 dark:border-indigo-900 bg-indigo-50/40 dark:bg-indigo-950/20">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                      {reviewing.status === 'PENDING_HR' ? 'HR Proposed LWD *' : 'Confirmed Final LWD *'}
                    </label>
                    <input
                      type="date"
                      value={reviewLwd}
                      onChange={(e) => setReviewLwd(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Reason if LWD changed
                    </label>
                    <input
                      type="text"
                      value={reviewLwdReason}
                      onChange={(e) => setReviewLwdReason(e.target.value)}
                      placeholder="e.g. 15-day notice handover"
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Review Note {reviewing.status === 'PENDING_HR' ? '(recommended)' : '(required to reject)'}
                  </label>
                  <textarea
                    rows={2}
                    value={reviewNote}
                    onChange={(e) => setReviewNote(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            )}

            {/* Exit Documents Manager (HR & CEO) */}
            {(reviewing.status === 'APPROVED' || reviewing.status === 'PENDING_CEO') && (
              <div className="space-y-3 p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/30">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <FileText className="w-4 h-4 text-indigo-600" />
                    <span>Exit Documents (Experience, Relieving, FnF, Slips)</span>
                  </div>
                  {reviewing.exitDocsExpiresAt && (
                    <span
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                        getExitDocsWindowState(reviewing.exitDocsExpiresAt).isExpired
                          ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                          : 'bg-sky-100 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300'
                      }`}
                    >
                      {getExitDocsWindowState(reviewing.exitDocsExpiresAt).label} (
                      {formatKolkataDateTime(reviewing.exitDocsExpiresAt)})
                    </span>
                  )}
                </div>

                {role === 'HR' ? (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      <select
                        value={exitDocType}
                        onChange={(e) => setExitDocType(e.target.value as DocumentType)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                      >
                        {EXIT_DOCUMENT_TYPES.map((dt) => (
                          <option key={dt} value={dt}>
                            {EXIT_DOCUMENT_LABELS[dt]}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={exitDocNote}
                        onChange={(e) => setExitDocNote(e.target.value)}
                        placeholder="Optional note / month label"
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                    </div>

                    <DocumentUpload
                      staffId={reviewing.staffId}
                      documentType={exitDocType}
                      uploadedBy={actorEmail}
                      description={exitDocNote.trim() || undefined}
                      expiresAt={reviewing.exitDocsExpiresAt}
                      label={`Upload ${EXIT_DOCUMENT_LABELS[exitDocType]} (PDF/IMG, max 5MB)`}
                      onUploaded={(doc) => {
                        setExitDocs((prev) => [doc, ...prev]);
                        setExitDocNote('');
                      }}
                    />
                  </>
                ) : (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    HR uploads exit documents here. You can view or download uploaded documents below.
                  </p>
                )}

                <DocumentList
                  documents={exitDocs}
                  canDelete={role === 'HR'}
                  onDeleted={(id) => setExitDocs((prev) => prev.filter((d) => d.id !== id))}
                />

                {reviewing.status === 'APPROVED' && (
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-700 flex flex-wrap items-center gap-2 text-xs">
                    <CalendarClock className="w-3.5 h-3.5 text-slate-500" />
                    <input
                      type="number"
                      min={1}
                      max={90}
                      value={extendDays}
                      onChange={(e) => setExtendDays(e.target.value)}
                      className="w-16 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                    <span className="text-slate-500">days</span>
                    <input
                      type="text"
                      value={extendReason}
                      onChange={(e) => setExtendReason(e.target.value)}
                      placeholder="Reason to extend download window..."
                      className="flex-1 min-w-[140px] px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                    <button
                      type="button"
                      disabled={extending}
                      onClick={() => void handleExtendWindow()}
                      className="px-2.5 py-1 rounded bg-indigo-600 text-white font-semibold hover:bg-indigo-700 disabled:opacity-50"
                    >
                      {extending ? 'Extending...' : 'Extend Window'}
                    </button>
                  </div>
                )}

                {reviewing.status === 'APPROVED' && (
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-700 space-y-2 text-xs">
                    {revokeRequests.some(
                      (rv) =>
                        rv.resignationId === reviewing.id &&
                        (rv.status === 'PENDING_HR' || rv.status === 'PENDING_CEO')
                    ) ? (
                      <div className="p-2.5 rounded-lg bg-violet-50 dark:bg-violet-950/30 border border-violet-200 dark:border-violet-800 text-violet-700 dark:text-violet-300 flex items-center justify-between gap-2">
                        <span>A two-step revoke request is pending for this resignation.</span>
                        <button
                          type="button"
                          onClick={() => {
                            const pending = revokeRequests.find(
                              (rv) =>
                                rv.resignationId === reviewing.id &&
                                (rv.status === 'PENDING_HR' || rv.status === 'PENDING_CEO')
                            );
                            if (pending) {
                              setReviewing(null);
                              setView('revokes');
                              setReviewingRevoke(pending);
                              setRevokeReviewNote('');
                              setRevokeReviewError(null);
                            }
                          }}
                          className="font-semibold underline shrink-0"
                        >
                          Open Revoke
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <RotateCcw className="w-3.5 h-3.5 text-violet-600" />
                        <input
                          type="text"
                          value={revokeReasonInput}
                          onChange={(e) => setRevokeReasonInput(e.target.value)}
                          placeholder="Reason to revoke this approved resignation (HR → CEO)..."
                          className="flex-1 min-w-[180px] px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                        />
                        <button
                          type="button"
                          disabled={revokeSubmitting}
                          onClick={() => void handleRequestRevoke(reviewing)}
                          className="px-2.5 py-1 rounded bg-violet-600 text-white font-semibold hover:bg-violet-700 disabled:opacity-50"
                        >
                          {revokeSubmitting ? 'Submitting...' : 'Request Revoke'}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button
                onClick={() => setReviewing(null)}
                className="px-3.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Close
              </button>
              {canAct(reviewing) && (
                <>
                  <button
                    onClick={() => void handleDecision('REJECT')}
                    disabled={reviewSaving}
                    className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-red-600 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 disabled:opacity-50"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Reject</span>
                  </button>
                  <button
                    onClick={() => void handleDecision('APPROVE')}
                    disabled={reviewSaving}
                    className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {reviewing.status === 'PENDING_HR' ? (
                      <ArrowRight className="w-3.5 h-3.5" />
                    ) : (
                      <CheckCircle className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {reviewSaving
                        ? 'Saving...'
                        : reviewing.status === 'PENDING_HR'
                        ? 'Approve LWD & Send to CEO'
                        : 'Confirm Final LWD & Approve'}
                    </span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Revoke Request Review Modal */}
      {reviewingRevoke && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl p-6 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Revoke Resignation — {staffById.get(reviewingRevoke.staffId)?.fullName || reviewingRevoke.staffId}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Two-step approval: HR review → CEO final confirmation.
              </p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-xs space-y-1">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Status</span>
                <span className="font-semibold">{revokeStatusLabels[reviewingRevoke.status]}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Requested by</span>
                <span>{reviewingRevoke.requestedByEmail}</span>
              </div>
              <div>
                <span className="text-slate-500">Reason:</span> {reviewingRevoke.reason}
              </div>
              {reviewingRevoke.hrReviewedBy && (
                <div>
                  <span className="text-slate-500">HR review:</span> {reviewingRevoke.hrReviewedBy}
                  {reviewingRevoke.hrNote ? ` · ${reviewingRevoke.hrNote}` : ''}
                </div>
              )}
              {reviewingRevoke.ceoReviewedBy && (
                <div>
                  <span className="text-slate-500">CEO approval:</span> {reviewingRevoke.ceoReviewedBy}
                  {reviewingRevoke.ceoNote ? ` · ${reviewingRevoke.ceoNote}` : ''}
                </div>
              )}
              {reviewingRevoke.rejectionNote && (
                <div className="text-rose-600 dark:text-rose-400">
                  Rejected ({reviewingRevoke.rejectionStage}): {reviewingRevoke.rejectionNote}
                </div>
              )}
            </div>
            {revokeReviewError && (
              <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                {revokeReviewError}
              </div>
            )}
            {canActRevoke(reviewingRevoke) && (
              <div className="space-y-1.5 text-xs">
                <label className="block font-medium">Review Note (required to reject)</label>
                <textarea
                  rows={2}
                  value={revokeReviewNote}
                  onChange={(e) => setRevokeReviewNote(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <button
                onClick={() => setReviewingRevoke(null)}
                className="px-3.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Close
              </button>
              {(reviewingRevoke.status === 'PENDING_HR' || reviewingRevoke.status === 'PENDING_CEO') && (
                <button
                  disabled={revokeReviewSaving}
                  onClick={() => void handleWithdrawRevoke(reviewingRevoke.id)}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-600 border border-slate-200 rounded-lg hover:bg-slate-50"
                >
                  Withdraw
                </button>
              )}
              {canActRevoke(reviewingRevoke) && (
                <>
                  <button
                    disabled={revokeReviewSaving}
                    onClick={() => void handleRevokeDecision('REJECT')}
                    className="px-3.5 py-1.5 text-xs font-semibold text-red-600 bg-red-50 border border-red-200 rounded-lg"
                  >
                    Reject
                  </button>
                  <button
                    disabled={revokeReviewSaving}
                    onClick={() => void handleRevokeDecision('APPROVE')}
                    className="px-3.5 py-1.5 text-xs font-semibold text-white bg-violet-600 hover:bg-violet-700 rounded-lg disabled:opacity-50"
                  >
                    {reviewingRevoke.status === 'PENDING_HR'
                      ? 'Approve & Send to CEO'
                      : 'Final Approve & Revoke'}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Rejoin Request Review Modal */}
      {reviewingRejoin && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl p-6 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Rejoin Request — {staffById.get(reviewingRejoin.staffId)?.fullName || reviewingRejoin.staffId}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Status: {rejoinStatusLabels[reviewingRejoin.status]}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-xs space-y-1">
              <div><span className="text-slate-500">Reason:</span> {reviewingRejoin.reason}</div>
              <div><span className="text-slate-500">Requested join date:</span> {formatKolkataDate(reviewingRejoin.requestedJoinDate)}</div>
            </div>
            {rejoinError && (
              <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                {rejoinError}
              </div>
            )}
            {canActRejoin(reviewingRejoin) && (
              <div className="space-y-3 text-xs">
                <div>
                  <label className="block font-medium mb-1">Approved Rejoin Date</label>
                  <input
                    type="date"
                    value={rejoinDateInput}
                    onChange={(e) => setRejoinDateInput(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Note (required to reject)</label>
                  <textarea
                    rows={2}
                    value={rejoinNoteInput}
                    onChange={(e) => setRejoinNoteInput(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setReviewingRejoin(null)}
                className="px-3.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Close
              </button>
              {canActRejoin(reviewingRejoin) && (
                <>
                  <button
                    disabled={rejoinSaving}
                    onClick={() => void handleRejoinDecision('REJECT')}
                    className="px-3.5 py-1.5 text-xs font-semibold text-red-600 bg-red-50 border border-red-200 rounded-lg"
                  >
                    Reject
                  </button>
                  <button
                    disabled={rejoinSaving}
                    onClick={() => void handleRejoinDecision('APPROVE')}
                    className="px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 rounded-lg"
                  >
                    {reviewingRejoin.status === 'PENDING_HR' ? 'Approve & Send to CEO' : 'Approve & Reactivate'}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Submit On Behalf Modal */}
      {isOnBehalfOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Submit Resignation On Behalf</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                The request still requires HR review, then CEO final approval.
              </p>
            </div>
            {onBehalfError && (
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                {onBehalfError}
              </div>
            )}
            <form onSubmit={handleSubmitOnBehalf} className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Staff Member *</label>
                <select
                  value={onBehalfStaffId}
                  onChange={(e) => setOnBehalfStaffId(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                >
                  <option value="">Select active staff...</option>
                  {activeStaff.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.fullName} ({member.employeeCode})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Proposed Last Working Date *</label>
                <input
                  type="date"
                  required
                  value={onBehalfDate}
                  onChange={(e) => setOnBehalfDate(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Reason *</label>
                <textarea
                  rows={3}
                  required
                  value={onBehalfReason}
                  onChange={(e) => setOnBehalfReason(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsOnBehalfOpen(false)}
                  className="px-3.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={onBehalfSaving}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg disabled:opacity-50"
                >
                  <FileWarning className="w-3.5 h-3.5" />
                  <span>{onBehalfSaving ? 'Submitting...' : 'Submit for HR Review'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
