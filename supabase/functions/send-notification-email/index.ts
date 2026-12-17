// Supabase Edge Function: send-notification-email
// Triggered by a Database Webhook on public.notifications (INSERT)
// OR invoked directly by authenticated HR/CEO users (e.g. for salary slip emails).
//
// Required Supabase Secrets:
//   SMTP_HOST     = smtp-relay.brevo.com
//   SMTP_PORT     = 587
//   SMTP_USER     = <Brevo SMTP login>
//   SMTP_PASSWORD = <Brevo SMTP key>
//   SMTP_FROM     = "Topclues HR <ceo@topclues.in>" (verified sender in Brevo)
//   APP_URL       = "https://portal.topclues.in" (optional, used for portal link button)

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import nodemailer from 'npm:nodemailer@6.9.16';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';

const SMTP_HOST = Deno.env.get('SMTP_HOST') ?? 'smtp-relay.brevo.com';
const SMTP_PORT = Number(Deno.env.get('SMTP_PORT') ?? '587');
const SMTP_USER = Deno.env.get('SMTP_USER') ?? '';
const SMTP_PASSWORD = Deno.env.get('SMTP_PASSWORD') ?? '';
const SMTP_FROM = Deno.env.get('SMTP_FROM') ?? 'Topclues Solutions HR <ceo@topclues.in>';
const APP_URL = (Deno.env.get('APP_URL') ?? 'https://portal.topclues.in').replace(/\/+$/, '');

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

interface NotificationRecord {
  id: string;
  recipient_uid: string;
  recipient_email: string;
  actor_uid?: string | null;
  actor_email?: string | null;
  actor_role?: string | null;
  type: string;
  entity_type: string;
  entity_id: string;
  title: string;
  message: string;
  created_at?: string;
}

interface DirectEmailPayload {
  mode: 'direct';
  to: string;
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
}

interface RecipientContext {
  name: string;
  role: 'SUPER_ADMIN' | 'HR' | 'STAFF';
  email: string;
}

interface EmailPresentation {
  subject: string;
  badge: string;
  badgeColor: string;
  badgeBg: string;
  heading: string;
  intro: string;
  ctaLabel: string;
  ctaPath: string;
  signOff: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildEmailPresentation(
  record: NotificationRecord,
  recipient: RecipientContext
): EmailPresentation {
  const isManagement = recipient.role === 'SUPER_ADMIN' || recipient.role === 'HR';
  const roleLabel = recipient.role === 'SUPER_ADMIN' ? 'CEO' : recipient.role === 'HR' ? 'HR' : 'Team Member';

  switch (record.type) {
    case 'LEAVE_APPLIED':
      return {
        subject:
          recipient.role === 'HR'
            ? `Action Required: Leave Request — ${record.title}`
            : recipient.role === 'SUPER_ADMIN'
            ? `Leave Request Submitted (Pending HR) — ${record.title}`
            : `Leave Request Submitted — Topclues Solutions`,
        badge: recipient.role === 'HR' ? 'HR Review Needed' : 'Leave Submitted',
        badgeColor: '#1d4ed8',
        badgeBg: '#dbeafe',
        heading:
          recipient.role === 'HR'
            ? 'New Leave Request for HR Approval'
            : recipient.role === 'SUPER_ADMIN'
            ? 'New Staff Leave Request (Pending HR Step 1)'
            : 'Your Leave Request Has Been Submitted',
        intro:
          recipient.role === 'HR'
            ? 'A staff member has applied for leave and it requires your review (Step 1: HR Approval).'
            : recipient.role === 'SUPER_ADMIN'
            ? 'A staff member has submitted a leave request. It is currently with HR for Step 1 review before coming to you for final approval.'
            : 'Your leave request has been received and sent to HR for review. We will email you as it progresses.',
        ctaLabel: isManagement ? 'Review & Approve Leave' : 'View Leave Status',
        ctaPath: isManagement ? '/admin/leaves' : '/staff/leave',
        signOff: 'Topclues Solutions HR Desk',
      };

    case 'LEAVE_HR_APPROVED':
      return {
        subject:
          recipient.role === 'SUPER_ADMIN'
            ? `Action Required: Leave Approved by HR — Final CEO Approval Needed`
            : recipient.role === 'HR'
            ? `Leave Progress: Forwarded to CEO for Final Approval`
            : `Leave Update: Approved by HR (Awaiting CEO)`,
        badge: 'HR Approved',
        badgeColor: '#0369a1',
        badgeBg: '#e0f2fe',
        heading:
          recipient.role === 'SUPER_ADMIN'
            ? 'Leave Request Awaiting Final CEO Approval'
            : recipient.role === 'HR'
            ? 'Leave Approved by HR & Sent to CEO'
            : 'Your Leave Was Approved by HR',
        intro:
          recipient.role === 'SUPER_ADMIN'
            ? 'HR has reviewed and approved this leave request (Step 1). Please review for your final approval (Step 2).'
            : recipient.role === 'HR'
            ? 'This leave request has been approved by HR and forwarded to the CEO for final approval.'
            : 'HR has approved your leave request. It has been forwarded to the CEO for final confirmation.',
        ctaLabel: recipient.role === 'SUPER_ADMIN' ? 'Final Approve / Reject' : 'Track Leave Status',
        ctaPath: isManagement ? '/admin/leaves' : '/staff/leave',
        signOff: 'Topclues Solutions HR Desk',
      };

    case 'LEAVE_CEO_APPROVED':
    case 'LEAVE_APPROVED':
      return {
        subject:
          recipient.role === 'STAFF'
            ? `Leave Approved — Topclues Solutions`
            : `Leave Final Approved by CEO — Topclues Solutions`,
        badge: 'Final Approved',
        badgeColor: '#047857',
        badgeBg: '#d1fae5',
        heading:
          recipient.role === 'STAFF'
            ? 'Your Leave Request Has Been Approved'
            : 'Leave Request Final Approved',
        intro:
          recipient.role === 'STAFF'
            ? 'Good news — your leave request has received final approval from the CEO. Please ensure a smooth handover before your time off.'
            : 'This leave request has received final CEO approval and the staff member has been notified.',
        ctaLabel: 'View Leave Calendar',
        ctaPath: isManagement ? '/admin/leaves' : '/staff/leave',
        signOff: 'Topclues Solutions HR & Leadership',
      };

    case 'LEAVE_REJECTED':
      return {
        subject: `Leave Request Update — Not Approved`,
        badge: 'Declined',
        badgeColor: '#be123c',
        badgeBg: '#ffe4e6',
        heading: 'Leave Request Not Approved',
        intro: 'Your leave request could not be approved at this time. Please see the details below.',
        ctaLabel: 'View Leave Details',
        ctaPath: isManagement ? '/admin/leaves' : '/staff/leave',
        signOff: 'Topclues Solutions HR Desk',
      };

    case 'LEAVE_CANCELLED':
      return {
        subject: `Leave Cancelled — ${record.title}`,
        badge: 'Cancelled',
        badgeColor: '#475569',
        badgeBg: '#f1f5f9',
        heading: 'Leave Request Cancelled',
        intro: isManagement
          ? 'A staff member has cancelled their leave request. No further action is required.'
          : 'Your leave request has been cancelled as requested.',
        ctaLabel: 'Open Leave Portal',
        ctaPath: isManagement ? '/admin/leaves' : '/staff/leave',
        signOff: 'Topclues Solutions HR Desk',
      };

    case 'LEAVE_HANDOVER_ASSIGNED':
    case 'LEAVE_HANDOVER_CONFIRMED':
    case 'LEAVE_HANDOVER_REMINDER':
    case 'LEAVE_HANDOVER_FOLLOWUP':
    case 'LEAVE_HANDOVER_ACKNOWLEDGED':
    case 'LEAVE_HANDOVER_COMPLETED':
    case 'LEAVE_HANDOVER_CANCELLED':
      return {
        subject: `${record.title} — Topclues Solutions`,
        badge:
          record.type === 'LEAVE_HANDOVER_CANCELLED'
            ? 'Handover Cancelled'
            : record.type === 'LEAVE_HANDOVER_COMPLETED'
            ? 'Handover Completed'
            : record.type === 'LEAVE_HANDOVER_ACKNOWLEDGED'
            ? 'Handover Acknowledged'
            : 'Leave Handover',
        badgeColor:
          record.type === 'LEAVE_HANDOVER_CANCELLED'
            ? '#475569'
            : record.type === 'LEAVE_HANDOVER_COMPLETED'
            ? '#047857'
            : '#4338ca',
        badgeBg:
          record.type === 'LEAVE_HANDOVER_CANCELLED'
            ? '#f1f5f9'
            : record.type === 'LEAVE_HANDOVER_COMPLETED'
            ? '#d1fae5'
            : '#e0e7ff',
        heading: record.title,
        intro:
          record.type === 'LEAVE_HANDOVER_ASSIGNED'
            ? 'A colleague has assigned you a leave handover task. Please review and acknowledge it in the portal.'
            : record.type === 'LEAVE_HANDOVER_CONFIRMED'
            ? 'The leave request has received final approval. Please cover your assigned handover task as scheduled.'
            : 'Here is an update regarding a leave handover task.',
        ctaLabel: isManagement ? 'View Leave & Handovers' : 'Open My Handover Tasks',
        ctaPath: isManagement ? '/admin/leaves' : '/staff/leave',
        signOff: 'Topclues Solutions HR Desk',
      };

    case 'RESIGNATION_SUBMITTED':
      return {
        subject: `Resignation Notice Submitted — Action Required`,
        badge: 'Resignation',
        badgeColor: '#b45309',
        badgeBg: '#fef3c7',
        heading: 'New Resignation Submission',
        intro: isManagement
          ? 'A team member has submitted a resignation request for HR & CEO review.'
          : 'Your resignation request has been received.',
        ctaLabel: isManagement ? 'Review Resignation' : 'View Resignation Status',
        ctaPath: isManagement ? '/admin/resignations' : '/staff/resignation',
        signOff: 'Topclues Solutions HR Desk',
      };

    case 'RESIGNATION_HR_APPROVED':
    case 'RESIGNATION_CEO_APPROVED':
    case 'RESIGNATION_REJECTED':
      return {
        subject: `Resignation Update — ${record.title}`,
        badge: record.type.includes('REJECTED') ? 'Declined' : 'Resignation Update',
        badgeColor: record.type.includes('REJECTED') ? '#be123c' : '#047857',
        badgeBg: record.type.includes('REJECTED') ? '#ffe4e6' : '#d1fae5',
        heading: record.title,
        intro: 'Please review the latest update regarding the resignation request below.',
        ctaLabel: 'Open Portal',
        ctaPath: isManagement ? '/admin/resignations' : '/staff/resignation',
        signOff: 'Topclues Solutions HR & Leadership',
      };

    case 'EXPENSE_SUBMITTED':
    case 'EXPENSE_APPROVED':
    case 'EXPENSE_REJECTED':
      return {
        subject: `Expense Claim — ${record.title}`,
        badge: 'Expense Claim',
        badgeColor: record.type === 'EXPENSE_REJECTED' ? '#be123c' : '#0f766e',
        badgeBg: record.type === 'EXPENSE_REJECTED' ? '#ffe4e6' : '#ccfbf1',
        heading: record.title,
        intro: isManagement
          ? 'Please review the expense claim details below.'
          : 'Here is an update on your expense claim.',
        ctaLabel: isManagement ? 'Review Expense Claims' : 'View My Claims',
        ctaPath: isManagement ? '/admin/expenses' : '/staff/expenses',
        signOff: 'Topclues Solutions Finance & HR',
      };

    case 'BANK_CHANGE_SUBMITTED':
    case 'BANK_CHANGE_APPROVED':
    case 'BANK_CHANGE_REJECTED':
      return {
        subject: `Bank Account Update — ${record.title}`,
        badge: 'Bank Details',
        badgeColor: record.type === 'BANK_CHANGE_REJECTED' ? '#be123c' : '#0369a1',
        badgeBg: record.type === 'BANK_CHANGE_REJECTED' ? '#ffe4e6' : '#e0f2fe',
        heading: record.title,
        intro: isManagement
          ? 'A staff bank detail change request requires verification.'
          : 'Here is an update on your bank account change request.',
        ctaLabel: isManagement ? 'Review Bank Requests' : 'View Bank Details',
        ctaPath: isManagement ? '/admin/staff' : '/staff/bank',
        signOff: 'Topclues Solutions Payroll Team',
      };

    case 'TERMS_PUBLISHED':
    case 'RULES_UPDATED':
      return {
        subject: `${record.title} — Topclues Solutions`,
        badge: 'Policy & Rules Update',
        badgeColor: '#6d28d9',
        badgeBg: '#ede9fe',
        heading: record.title,
        intro: 'Please take a moment to review the updated company rules and policies below.',
        ctaLabel: 'Review Rules in Portal',
        ctaPath: isManagement ? '/admin/settings' : '/staff/terms',
        signOff: 'Topclues Solutions Management',
      };

    case 'SALARY_SLIP_SENT':
    case 'SALARY_REVISED':
    case 'SALARY_REVISION_CREATED':
    case 'SALARY_REVISION_APPROVED':
    case 'SALARY_REVISION_REJECTED':
      return {
        subject: `${record.title} — Topclues Solutions`,
        badge: 'Payroll & Salary',
        badgeColor: '#4338ca',
        badgeBg: '#e0e7ff',
        heading: record.title,
        intro: 'Please see the payroll update below.',
        ctaLabel: 'Open Payroll Portal',
        ctaPath: isManagement ? '/admin/payroll' : '/staff/salary',
        signOff: 'Topclues Solutions Payroll Team',
      };

    default:
      return {
        subject: `${record.title} — Topclues Solutions`,
        badge: 'HR Update',
        badgeColor: '#0f172a',
        badgeBg: '#f1f5f9',
        heading: record.title,
        intro: 'Here is an important update from Topclues Solutions HR.',
        ctaLabel: 'Open Topclues Portal',
        ctaPath: '/',
        signOff: 'Topclues Solutions HR Team',
      };
  }
}

function buildNotificationEmailHtml(
  record: NotificationRecord,
  recipient: RecipientContext
): { subject: string; html: string; text: string } {
  const pres = buildEmailPresentation(record, recipient);
  const greetingName = escapeHtml(recipient.name || 'Team');
  const message = escapeHtml(record.message || '').replace(/\n/g, '<br />');
  const ctaUrl = `${APP_URL}${pres.ctaPath.startsWith('/') ? pres.ctaPath : `/${pres.ctaPath}`}`;

  const html = `
<!DOCTYPE html>
<html>
  <body style="margin:0;padding:0;background-color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1e293b;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:24px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
            <tr>
              <td style="background:#0f172a;padding:20px 26px;">
                <div style="font-size:18px;font-weight:700;color:#ffffff;letter-spacing:-0.01em;">Topclues Solutions</div>
              </td>
            </tr>
            <tr>
              <td style="padding:26px;">
                <span style="display:inline-block;padding:4px 10px;border-radius:9999px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:${pres.badgeColor};background:${pres.badgeBg};">
                  ${escapeHtml(pres.badge)}
                </span>
                <h2 style="margin:14px 0 12px;font-size:20px;line-height:1.35;color:#0f172a;">${escapeHtml(pres.heading)}</h2>

                <p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:#334155;">Dear <strong>${greetingName}</strong>,</p>
                <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#334155;">${escapeHtml(pres.intro)}</p>

                <div style="background:#f8fafc;border-left:4px solid ${pres.badgeColor};border-radius:6px;padding:14px 16px;margin:18px 0;font-size:14px;line-height:1.6;color:#1e293b;">
                  ${message}
                </div>

                <div style="text-align:center;margin:26px 0 22px;">
                  <a href="${escapeHtml(ctaUrl)}" style="display:inline-block;background:#0f172a;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 24px;border-radius:8px;">
                    ${escapeHtml(pres.ctaLabel)}
                  </a>
                </div>

                <p style="margin:0;font-size:14px;line-height:1.6;color:#475569;">
                  Warm regards,<br />
                  <strong>${escapeHtml(pres.signOff)}</strong>
                </p>
              </td>
            </tr>
            <tr>
              <td style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:12px 26px;font-size:12px;color:#64748b;text-align:center;">
                Topclues Solutions &bull; HR &amp; Payroll Portal
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`.trim();

  const text = `Dear ${recipient.name || 'Team'},\n\n${pres.intro}\n\n${record.message}\n\n${pres.ctaLabel}: ${ctaUrl}\n\nWarm regards,\n${pres.signOff}`;

  return { subject: pres.subject, html, text };
}

function createTransporter() {
  return nodemailer.createTransport({
    host: SMTP_HOST,
    port: SMTP_PORT,
    secure: SMTP_PORT === 465,
    auth: {
      user: SMTP_USER,
      pass: SMTP_PASSWORD,
    },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return new Response('Method Not Allowed', { status: 405, headers: corsHeaders });
  }

  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !SMTP_USER || !SMTP_PASSWORD) {
    return new Response(
      JSON.stringify({ error: 'Missing Supabase or Brevo SMTP environment secrets.' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  try {
    const body = await req.json();
    const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
    const transporter = createTransporter();

    // Mode 1: Direct email invocation (from authenticated HR/CEO session)
    if (body?.mode === 'direct') {
      const authHeader = req.headers.get('Authorization') ?? '';
      const token = authHeader.replace(/^Bearer\s+/i, '').trim();
      if (!token) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      const authClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY || SUPABASE_SERVICE_ROLE_KEY);
      const { data: userData, error: userErr } = await authClient.auth.getUser(token);
      if (userErr || !userData?.user) {
        return new Response(JSON.stringify({ error: 'Invalid auth token' }), {
          status: 401,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      const direct = body as DirectEmailPayload;
      if (!direct.to || !direct.subject || !direct.html) {
        return new Response(JSON.stringify({ error: 'Missing to, subject, or html' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      const info = await transporter.sendMail({
        from: SMTP_FROM,
        to: direct.to,
        replyTo: direct.replyTo,
        subject: direct.subject,
        html: direct.html,
        text: direct.text,
      });

      return new Response(JSON.stringify({ sent: true, messageId: info.messageId }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Mode 2: Database Webhook / Trigger on public.notifications (INSERT)
    // Email notifications are disabled; only direct emails (e.g. salary slips) are sent.
    return new Response(JSON.stringify({ skipped: 'Email notifications are disabled' }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });

    const rawRecord: NotificationRecord | undefined = body?.record ?? body;
    if (!rawRecord?.id || !rawRecord?.recipient_uid) {
      return new Response(JSON.stringify({ skipped: 'Missing notification record id or recipient_uid' }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: verified, error: verifyErr } = await admin
      .from('notifications')
      .select('*')
      .eq('id', rawRecord.id)
      .single();

    if (verifyErr || !verified) {
      return new Response(JSON.stringify({ skipped: 'Notification record not found' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const record = verified as NotificationRecord;

    // Look up recipient role and name for personalized HR email
    const [{ data: profile }, { data: staff }] = await Promise.all([
      admin
        .from('profiles')
        .select('role, email, display_name')
        .eq('id', record.recipient_uid)
        .maybeSingle(),
      admin
        .from('staff_profiles')
        .select('full_name, google_email, personal_email')
        .eq('uid', record.recipient_uid)
        .maybeSingle(),
    ]);

    let recipientEmail = (record.recipient_email || profile?.email || '').trim();
    if (!recipientEmail.includes('@')) {
      recipientEmail = staff?.google_email || staff?.personal_email || '';
    }

    if (!recipientEmail || !recipientEmail.includes('@')) {
      return new Response(JSON.stringify({ skipped: 'No valid recipient email' }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const role = (profile?.role as RecipientContext['role']) || 'STAFF';
    if (role === 'SUPER_ADMIN') {
      return new Response(JSON.stringify({ skipped: 'Super Admin notifications are disabled' }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const fallbackName =
      role === 'HR' ? 'HR Team' : 'Team Member';
    const recipient: RecipientContext = {
      name: staff?.full_name || profile?.display_name || fallbackName,
      role,
      email: recipientEmail,
    };

    const { subject, html, text } = buildNotificationEmailHtml(record, recipient);
    const info = await transporter.sendMail({
      from: SMTP_FROM,
      to: recipientEmail,
      subject,
      html,
      text,
    });

    return new Response(
      JSON.stringify({ sent: true, to: recipientEmail, role, messageId: info.messageId }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Brevo SMTP delivery error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
