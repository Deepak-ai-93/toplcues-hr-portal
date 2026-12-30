/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { AlertTriangle, FileText, X } from 'lucide-react';
import React, { useEffect } from 'react';
import { formatKolkataDate } from '../../lib/payrollCalculator';

interface ResignationImportantNoteModalProps {
  open: boolean;
  lastWorkingDate?: string | null;
  onClose: () => void;
  onOpenExitDocs?: () => void;
}

const EXIT_DOCUMENTS_BULLETS = [
  'Experience Letter',
  'Relieving Letter',
  'Salary Slips',
  'Blank Cheque (if provided personally against a signed acknowledgement)',
  'Any other applicable employment-related documents',
];

export const ResignationImportantNoteModal: React.FC<ResignationImportantNoteModalProps> = ({
  open,
  lastWorkingDate,
  onClose,
  onOpenExitDocs,
}) => {
  useEffect(() => {
    if (!open) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-slate-900/60 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="resignation-important-note-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-xl max-h-[90dvh] sm:max-h-[85dvh] flex flex-col bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        {/* Sticky Header */}
        <div className="shrink-0 flex items-start justify-between gap-3 px-4 py-3.5 sm:px-6 sm:py-4 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200/80 dark:border-amber-900/60">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-900/50 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="resignation-important-note-title"
                className="text-base sm:text-lg font-bold tracking-tight text-amber-950 dark:text-amber-100"
              >
                :: Important Note ::
              </h2>
              {lastWorkingDate && (
                <p className="text-[11px] sm:text-xs font-medium text-amber-800/90 dark:text-amber-300 mt-0.5">
                  Last Working Day: {formatKolkataDate(lastWorkingDate)}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close important note"
            className="p-1.5 rounded-lg text-amber-900/70 hover:text-amber-950 hover:bg-amber-200/60 dark:text-amber-300 dark:hover:bg-amber-900/50 transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body (Exact Copy) */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 sm:py-5 space-y-3.5 text-[13px] sm:text-sm leading-relaxed text-slate-700 dark:text-slate-200">
          <p>
            Please note that the Full and Final (F&amp;F) Settlement process is expected to be completed within{' '}
            <strong className="font-semibold text-slate-900 dark:text-white">
              5 days from your last working day
            </strong>
            , subject to the completion of all applicable clearance formalities and internal approvals.
          </p>

          <p>
            You are advised to download and securely save all applicable employment-related documents within this period, including:
          </p>

          <ul className="space-y-1.5 pl-5 list-disc marker:text-amber-600 dark:marker:text-amber-400 text-slate-800 dark:text-slate-100">
            {EXIT_DOCUMENTS_BULLETS.map((item) => (
              <li key={item} className="pl-1">
                {item}
              </li>
            ))}
          </ul>

          <p>
            If any additional documents are required that are not listed above, the same may be requested separately by sending an email to the company.
          </p>

          <p>
            Please be aware that access to employment-related records and document retrieval facilities may be discontinued after 5 days from your last working day. Therefore, you are requested to ensure that all necessary documents are collected and securely saved within the stipulated timeframe.
          </p>

          <p>
            Following the completion of the exit formalities and document-processing procedures by both parties, the availability of previously issued documents may no longer be guaranteed.
          </p>

          <p className="font-medium text-slate-800 dark:text-slate-100">
            We appreciate your cooperation and request you to take note of the above guidelines to ensure a smooth and hassle-free exit process.
          </p>
        </div>

        {/* Sticky Footer */}
        <div className="shrink-0 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 px-4 py-3.5 sm:px-6 sm:py-4 pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:pb-4 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-800">
          {onOpenExitDocs && (
            <button
              type="button"
              onClick={onOpenExitDocs}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 sm:py-2 rounded-xl text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <FileText className="w-4 h-4" />
              <span>View Exit Documents</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto inline-flex items-center justify-center px-5 py-2.5 sm:py-2 rounded-xl text-xs sm:text-sm font-semibold bg-amber-600 hover:bg-amber-700 text-white shadow-xs transition-colors"
          >
            I Understand
          </button>
        </div>
      </div>
    </div>
  );
};
