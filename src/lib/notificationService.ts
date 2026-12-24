/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Notification } from '../types';
import { supabase } from './supabase';

let channelSeq = 0;

export function subscribeToNotifications(
  recipientUid: string,
  onInsert: (notification: Notification) => void
): () => void {
  const channelName = `notifications:${recipientUid}:${++channelSeq}`;
  const channel = supabase
    .channel(channelName)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'notifications',
        filter: `recipient_uid=eq.${recipientUid}`,
      },
      (payload) => {
        const raw = payload.new as Record<string, unknown>;
        if (!raw) return;
        const mapped: Notification = {
          id: String(raw.id),
          recipientUid: String(raw.recipient_uid),
          recipientEmail: String(raw.recipient_email),
          actorUid: raw.actor_uid ? String(raw.actor_uid) : undefined,
          actorEmail: raw.actor_email ? String(raw.actor_email) : undefined,
          actorRole: raw.actor_role ? String(raw.actor_role) : undefined,
          type: raw.type as Notification['type'],
          entityType: raw.entity_type as Notification['entityType'],
          entityId: String(raw.entity_id),
          title: String(raw.title),
          message: String(raw.message),
          readAt: raw.read_at ? String(raw.read_at) : undefined,
          createdAt: String(raw.created_at),
        };
        onInsert(mapped);
      }
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}

/**
 * Subscribe to real-time changes on public.leave_requests (optionally scoped to one staffId).
 */
export function subscribeToLeaveRequests(
  onChange: () => void,
  staffId?: string
): () => void {
  const channelName = `leave_requests:${staffId || 'all'}:${++channelSeq}`;
  const filterConfig = staffId
    ? { event: '*' as const, schema: 'public', table: 'leave_requests', filter: `staff_id=eq.${staffId}` }
    : { event: '*' as const, schema: 'public', table: 'leave_requests' };

  const channel = supabase
    .channel(channelName)
    .on('postgres_changes', filterConfig, () => {
      onChange();
    })
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}

/**
 * Subscribe to real-time changes on public.leave_cancellations (optionally scoped to one staffId).
 */
export function subscribeToLeaveCancellations(
  onChange: () => void,
  staffId?: string
): () => void {
  const channelName = `leave_cancellations:${staffId || 'all'}:${++channelSeq}`;
  const filterConfig = staffId
    ? { event: '*' as const, schema: 'public', table: 'leave_cancellations', filter: `staff_id=eq.${staffId}` }
    : { event: '*' as const, schema: 'public', table: 'leave_cancellations' };

  const channel = supabase
    .channel(channelName)
    .on('postgres_changes', filterConfig, () => {
      onChange();
    })
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}

/**
 * Subscribe to real-time changes on public.profiles and public.staff
 * so HR/CEO dashboards reflect staff logins and status changes immediately.
 */
export function subscribeToStaffLoginStatus(onChange: () => void): () => void {
  const channelName = `staff_login_status:${++channelSeq}`;
  const channel = supabase
    .channel(channelName)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, () => {
      onChange();
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'staff' }, () => {
      onChange();
    })
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}
