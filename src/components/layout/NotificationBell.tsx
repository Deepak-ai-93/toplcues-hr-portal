/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Bell, BellRing, CheckCheck, X } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../../lib/api';
import { useAuth } from '../../lib/authContext';
import { subscribeToNotifications } from '../../lib/notificationService';
import {
  disableBackgroundPush,
  enableBackgroundPush,
  getCurrentPushSubscription,
  isWebPushSupported,
} from '../../lib/pushNotifications';
import type { Notification } from '../../types';
import { NotificationItem } from '../notifications/NotificationItem';

interface NotificationBellProps {
  onViewAll?: () => void;
}

export const NotificationBell: React.FC<NotificationBellProps> = ({ onViewAll }) => {
  const { currentUser } = useAuth();
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [liveToast, setLiveToast] = useState<Notification | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [pushSupported] = useState<boolean>(() => isWebPushSupported());
  const [pushEnabled, setPushEnabled] = useState<boolean>(false);
  const [pushBusy, setPushBusy] = useState<boolean>(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!currentUser?.id) return;
    let mounted = true;
    listNotifications(20)
      .then((rows) => {
        if (mounted) setNotifications(rows);
      })
      .catch(() => undefined);

    if (pushSupported) {
      getCurrentPushSubscription()
        .then((sub) => {
          if (mounted) setPushEnabled(Boolean(sub));
        })
        .catch(() => undefined);
    }

    const unsubscribe = subscribeToNotifications(currentUser.id, (incoming) => {
      setNotifications((prev) => [incoming, ...prev.filter((n) => n.id !== incoming.id)].slice(0, 20));
      setLiveToast(incoming);
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      toastTimerRef.current = window.setTimeout(() => {
        setLiveToast((current) => (current?.id === incoming.id ? null : current));
      }, 6000);
    });

    return () => {
      mounted = false;
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      unsubscribe();
    };
  }, [currentUser?.id]);

  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  const unreadCount = notifications.filter((n) => !n.readAt).length;

  const handleMarkRead = async (id: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, readAt: n.readAt ?? new Date().toISOString() } : n))
    );
    await markNotificationRead(id).catch(() => undefined);
  };

  const handleMarkAllRead = async () => {
    const now = new Date().toISOString();
    setNotifications((prev) => prev.map((n) => ({ ...n, readAt: n.readAt ?? now })));
    await markAllNotificationsRead().catch(() => undefined);
  };

  const handleTogglePush = async () => {
    if (!currentUser?.id || pushBusy) return;
    setPushBusy(true);
    try {
      if (pushEnabled) {
        await disableBackgroundPush();
        setPushEnabled(false);
      } else {
        const ok = await enableBackgroundPush(currentUser.id);
        setPushEnabled(ok);
      }
    } catch {
      // Permission denied or push unavailable
    } finally {
      setPushBusy(false);
    }
  };

  return (
    <div className="relative" ref={dropdownRef}>
      <button
        type="button"
        onClick={() => setIsOpen((open) => !open)}
        aria-label="Notifications"
        className="relative p-2 rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 transition-colors"
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <div className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] sm:w-96 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-lg z-50 overflow-hidden">
          <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Notifications {unreadCount > 0 ? `(${unreadCount})` : ''}
            </span>
            <div className="flex items-center gap-2">
              {pushSupported && (
                <button
                  type="button"
                  disabled={pushBusy}
                  onClick={() => void handleTogglePush()}
                  title={pushEnabled ? 'Disable background push alerts' : 'Enable background push alerts'}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                    pushEnabled
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  <BellRing className="w-3 h-3" />
                  <span>{pushEnabled ? 'Push On' : 'Enable Push'}</span>
                </button>
              )}
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-400"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  Mark all read
                </button>
              )}
            </div>
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
            {notifications.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No notifications yet.
              </div>
            ) : (
              notifications.slice(0, 8).map((item) => (
                <NotificationItem
                  key={item.id}
                  notification={item}
                  onMarkRead={handleMarkRead}
                  compact
                />
              ))
            )}
          </div>

          {onViewAll && (
            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                onViewAll();
              }}
              className="w-full py-2 text-center text-xs font-medium text-indigo-600 hover:bg-slate-50 dark:text-indigo-400 dark:hover:bg-slate-800/60 border-t border-slate-200 dark:border-slate-800"
            >
              View all notifications
            </button>
          )}
        </div>
      )}

      {liveToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 right-4 z-50 w-80 sm:w-96 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-slate-900 shadow-xl p-3.5 flex items-start gap-3"
        >
          <div className="mt-0.5 p-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 shrink-0">
            <Bell className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
              {liveToast.title}
            </div>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300 line-clamp-3">
              {liveToast.message}
            </p>
            {onViewAll && (
              <button
                type="button"
                onClick={() => {
                  const id = liveToast.id;
                  setLiveToast(null);
                  void handleMarkRead(id);
                  onViewAll();
                }}
                className="mt-1.5 text-[11px] font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-400"
              >
                View notifications
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setLiveToast(null)}
            aria-label="Dismiss notification"
            className="p-1 rounded text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
