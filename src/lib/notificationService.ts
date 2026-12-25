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
        const row = payload.new as Record<string, unknown>;
        if (!row || !row.id) return;
        onInsert({
          id: String(row.id),
          recipientUid: String(row.recipient_uid),
          recipientEmail: String(row.recipient_email),
          actorUid: row.actor_uid ? String(row.actor_uid) : undefined,
          actorEmail: row.actor_email ? String(row.actor_email) : undefined,
          actorRole: row.actor_role ? String(row.actor_role) : undefined,
          type: String(row.type) as Notification['type'],
          entityType: String(row.entity_type) as Notification['entityType'],
          entityId: String(row.entity_id),
          title: String(row.title),
          message: String(row.message),
          readAt: row.read_at ? String(row.read_at) : undefined,
          createdAt: String(row.created_at),
        });
      }
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}

/**
 * Subscribe to real-time changes on public.leave_requests so HR, CEO, and staff
 * portals stay synchronized when leaves are applied, approved, rejected, or cancelled.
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
 * Subscribe to real-time changes on public.leave_cancellations.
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

/**
 * Subscribe to real-time changes on public.expense_claims so HR & CEO payroll
 * reflects newly approved expense/incentive/outdoor/extra-hours/holiday claims instantly.
 */
export function subscribeToExpenseClaims(onChange: () => void): () => void {
  const channelName = `expense_claims:${++channelSeq}`;
  const channel = supabase
    .channel(channelName)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'expense_claims' }, () => {
      onChange();
    })
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}
