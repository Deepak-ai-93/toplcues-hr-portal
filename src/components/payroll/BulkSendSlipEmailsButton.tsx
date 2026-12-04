/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { MailCheck } from 'lucide-react';
import React, { useState } from 'react';
import { queueOrSendSalarySlipEmail } from '../../lib/emailService';
import type { CompanySettings, PayrollRecord } from '../../types';

interface BulkSendSlipEmailsButtonProps {
  periodId: string;
  records: PayrollRecord[];
  company: CompanySettings | null;
  senderUid: string;
  senderEmail: string;
  senderRole: 'SUPER_ADMIN' | 'HR';
  onCompleted: (sentStaffIds: string[], failedCount: number) => void;
}

export const BulkSendSlipEmailsButton: React.FC<BulkSendSlipEmailsButtonProps> = ({
  periodId,
  records,
  company,
  senderUid,
  senderEmail,
  senderRole,
  onCompleted,
}) => {
  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const eligible = records.filter((r) => r.emailStatus !== 'Sent');

  async function handleBulkSend() {
    if (!company || eligible.length === 0) return;
    if (!window.confirm(`Send salary slip emails to ${eligible.length} staff member(s)?`)) {
      return;
    }

    const [yearStr, monthStr] = periodId.split('-');
    const monthNames = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December',
    ];
    const monthName = monthNames[parseInt(monthStr, 10) - 1] || 'Current';
    const year = parseInt(yearStr, 10);

    setSending(true);
    setProgress({ done: 0, total: eligible.length });

    const sentIds: string[] = [];
    let failedCount = 0;

    for (let i = 0; i < eligible.length; i++) {
      const record = eligible[i];
      try {
        const res = await queueOrSendSalarySlipEmail({
          record,
          monthName,
          year,
          company,
          senderUid,
          senderEmail,
          senderRole,
        });
        if (res.success) {
          sentIds.push(record.staffId);
        } else {
          failedCount++;
        }
      } catch {
        failedCount++;
      }
      setProgress({ done: i + 1, total: eligible.length });
    }

    setSending(false);
    setProgress(null);
    onCompleted(sentIds, failedCount);
  }

  return (
    <button
      type="button"
      onClick={handleBulkSend}
      disabled={sending || !company || eligible.length === 0}
      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
    >
      <MailCheck className="w-3.5 h-3.5" />
      {sending && progress
        ? `Sending ${progress.done}/${progress.total}...`
        : eligible.length > 0
        ? `Send All (${eligible.length})`
        : 'All Sent'}
    </button>
  );
};
