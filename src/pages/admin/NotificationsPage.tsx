/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { NotificationList } from '../../components/notifications/NotificationList';
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../../lib/api';
import { useAuth } from '../../lib/authContext';
import { subscribeToNotifications } from '../../lib/notificationService';
import type { Notification } from '../../types';

export const NotificationsPage: React.FC = () => {
  const { currentUser } = useAuth();
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!currentUser?.id) return;
    setIsLoading(true);
    setError(null);
    listNotifications(100)
      .then(setNotifications)
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Failed to load notifications.');
      })
      .finally(() => setIsLoading(false));

    const unsubscribe = subscribeToNotifications(currentUser.id, (incoming) => {
      setNotifications((prev) => [incoming, ...prev.filter((n) => n.id !== incoming.id)]);
    });
    return unsubscribe;
  }, [currentUser?.id]);

  const handleMarkRead = async (id: string) => {
    const previous = notifications;
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, readAt: n.readAt ?? new Date().toISOString() } : n))
    );
    try {
      await markNotificationRead(id);
    } catch (err) {
      setNotifications(previous);
      setError(err instanceof Error ? err.message : 'Failed to mark notification as read.');
    }
  };

  const handleMarkAllRead = async () => {
    const previous = notifications;
    const now = new Date().toISOString();
    setNotifications((prev) => prev.map((n) => ({ ...n, readAt: n.readAt ?? now })));
    try {
      await markAllNotificationsRead();
    } catch (err) {
      setNotifications(previous);
      setError(err instanceof Error ? err.message : 'Failed to mark all notifications as read.');
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">Notification Center</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Real-time alerts for leave requests, resignations, salary revisions, and approvals.
        </p>
      </div>
      {error && (
        <div className="p-3 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      <NotificationList
        notifications={notifications}
        isLoading={isLoading}
        onMarkRead={handleMarkRead}
        onMarkAllRead={handleMarkAllRead}
      />
    </div>
  );
};
