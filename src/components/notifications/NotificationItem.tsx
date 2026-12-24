/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Bell, CalendarDays, Check, CheckCircle2, FileText, Mail, TrendingUp, UserMinus, XCircle } from 'lucide-react';
import React from 'react';
import type { Notification } from '../../types';

interface NotificationItemProps {
  notification: Notification;
  onMarkRead?: (id: string) => void;
  compact?: boolean;
}

function getNotificationIcon(type: Notification['type']) {
  switch (type) {
    case 'LEAVE_APPLIED':
    case 'LEAVE_CANCELLED':
    case 'LEAVE_EDITED':
    case 'LEAVE_CANCELLATION_REQUESTED':
      return <CalendarDays className="w-4 h-4 text-blue-600 dark:text-blue-400" />;
    case 'LEAVE_APPROVED':
    case 'LEAVE_HR_APPROVED':
    case 'LEAVE_CEO_APPROVED':
    case 'LEAVE_CANCELLATION_HR_APPROVED':
    case 'LEAVE_CANCELLATION_APPROVED':
    case 'RESIGNATION_HR_APPROVED':
    case 'RESIGNATION_CEO_APPROVED':
    case 'SALARY_REVISION_APPROVED':
    case 'BANK_CHANGE_APPROVED':
      return <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />;
    case 'LEAVE_REJECTED':
    case 'LEAVE_CANCELLATION_REJECTED':
    case 'RESIGNATION_REJECTED':
    case 'SALARY_REVISION_REJECTED':
    case 'BANK_CHANGE_REJECTED':
      return <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" />;
    case 'LEAVE_CANCELLATION_WITHDRAWN':
      return <Bell className="w-4 h-4 text-slate-600 dark:text-slate-400" />;
    case 'RESIGNATION_SUBMITTED':
    case 'BANK_CHANGE_SUBMITTED':
      return <UserMinus className="w-4 h-4 text-amber-600 dark:text-amber-400" />;
    case 'SALARY_SLIP_SENT':
      return <Mail className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />;
    case 'SALARY_REVISED':
    case 'SALARY_REVISION_CREATED':
      return <TrendingUp className="w-4 h-4 text-violet-600 dark:text-violet-400" />;
    case 'OFFER_LETTER_UPLOADED':
    case 'TERMS_PUBLISHED':
    case 'RULES_UPDATED':
      return <FileText className="w-4 h-4 text-sky-600 dark:text-sky-400" />;
    default:
      return <Bell className="w-4 h-4 text-slate-600 dark:text-slate-400" />;
  }
}

export const NotificationItem: React.FC<NotificationItemProps> = ({
  notification,
  onMarkRead,
  compact = false,
}) => {
  const isUnread = !notification.readAt;
  const formattedTime = new Date(notification.createdAt).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  return (
    <div
      className={`flex items-start gap-3 transition-colors ${
        compact ? 'px-3 py-2.5' : 'px-4 py-3.5'
      } ${
        isUnread
          ? 'bg-indigo-50/70 dark:bg-indigo-950/30'
          : 'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/50'
      }`}
    >
      <div className="mt-0.5 p-2 rounded-lg bg-slate-100 dark:bg-slate-800 shrink-0">
        {getNotificationIcon(notification.type)}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <p className={`text-xs ${isUnread ? 'font-semibold text-slate-900 dark:text-slate-100' : 'font-medium text-slate-700 dark:text-slate-300'}`}>
            {notification.title}
          </p>
          {isUnread && (
            <span className="w-2 h-2 rounded-full bg-indigo-600 dark:bg-indigo-400 mt-1 shrink-0" />
          )}
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 break-words">
          {notification.message}
        </p>
        <div className="flex items-center justify-between gap-2 mt-1.5">
          <span className="text-[11px] text-slate-400 dark:text-slate-500">{formattedTime}</span>
          {isUnread && onMarkRead && (
            <button
              type="button"
              onClick={() => onMarkRead(notification.id)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 dark:hover:text-indigo-300"
            >
              <Check className="w-3 h-3" />
              Mark read
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
