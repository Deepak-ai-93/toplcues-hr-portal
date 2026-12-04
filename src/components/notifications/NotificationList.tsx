/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { BellOff, CheckCheck } from 'lucide-react';
import React from 'react';
import type { Notification } from '../../types';
import { NotificationItem } from './NotificationItem';

interface NotificationListProps {
  notifications: Notification[];
  isLoading?: boolean;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
}

export const NotificationList: React.FC<NotificationListProps> = ({
  notifications,
  isLoading = false,
  onMarkRead,
  onMarkAllRead,
}) => {
  const unreadCount = notifications.filter((n) => !n.readAt).length;

  return (
    <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Notifications
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {unreadCount > 0 ? `${unreadCount} unread notification(s)` : 'All caught up'}
          </p>
        </div>
        {unreadCount > 0 && (
          <button
            type="button"
            onClick={onMarkAllRead}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-indigo-600 text-white hover:bg-indigo-700 transition-colors"
          >
            <CheckCheck className="w-3.5 h-3.5" />
            Mark all read
          </button>
        )}
      </div>

      {isLoading ? (
        <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
          Loading notifications...
        </div>
      ) : notifications.length === 0 ? (
        <div className="p-10 flex flex-col items-center justify-center text-center">
          <BellOff className="w-8 h-8 text-slate-300 dark:text-slate-600 mb-2" />
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
            No notifications yet
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Updates on leaves, resignations, salary revisions, and slips will appear here.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {notifications.map((item) => (
            <NotificationItem key={item.id} notification={item} onMarkRead={onMarkRead} />
          ))}
        </div>
      )}
    </div>
  );
};
