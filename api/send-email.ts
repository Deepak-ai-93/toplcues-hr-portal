import type { IncomingMessage, ServerResponse } from 'node:http';
import { createClient } from '@supabase/supabase-js';
import nodemailer from 'nodemailer';

interface ApiRequest extends IncomingMessage {
  body?: unknown;
}

interface ApiResponse extends ServerResponse {
  status?: (code: number) => ApiResponse;
  json?: (data: unknown) => void;
}

interface NotificationEmailRow {
  id: string;
  recipient_uid: string;
  recipient_email: string;
  recipient_name: string;
  recipient_role: 'SUPER_ADMIN' | 'HR' | 'STAFF';
  type: string;
  entity_type: string;
  entity_id: string;
  title: string;
  message: string;
  created_at: string;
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

function sendJson(res: ApiResponse, statusCode: number, data: unknown) {
  if (typeof res.status === 'function' && typeof res.json === 'function') {
    const next = res.status(statusCode);
    if (typeof next?.json === 'function') {
      next.json(data);
      return;
    }
  }
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(data));
}

async function readJsonBody(req: ApiRequest): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object') {
    return req.body as Record<string, unknown>;
  }
  if (typeof req.body === 'string' && req.body.trim()) {
    return JSON.parse(req.body) as Record<string, unknown>;
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
}

function buildEmailPresentation(row: NotificationEmailRow): EmailPresentation {
  const role = row.recipient_role || 'STAFF';
  const isManagement = role === 'SUPER_ADMIN' || role === 'HR';

  switch (row.type) {
    case 'LEAVE_APPLIED':
      return {
        subject:
          role === 'HR'
            ? `Action Required: Leave Request — ${row.title}`
            : role === 'SUPER_ADMIN'
            ? `Leave Request Submitted (Pending HR) — ${row.title}`
            : `Leave Request Submitted — Topclues Solutions`,
        badge: role === 'HR' ? 'HR Review Needed' : 'Leave Submitted',
        badgeColor: '#1d4ed8',
        badgeBg: '#dbeafe',
        heading:
          role === 'HR'
            ? 'New Leave Request for HR Approval'
            : role === 'SUPER_ADMIN'
            ? 'New Staff Leave Request (Pending HR Step 1)'
            : 'Your Leave Request Has Been Submitted',
        intro:
          role === 'HR'
            ? 'A staff member has applied for leave and it requires your review (Step 1: HR Approval).'
            : role === 'SUPER_ADMIN'
            ? 'A staff member has submitted a leave request. It is currently with HR for Step 1 review before coming to you for final approval.'
            : 'Your leave request has been received and sent to HR for review. We will email you as it progresses.',
        ctaLabel: isManagement ? 'Review & Approve Leave' : 'View Leave Status',
        ctaPath: isManagement ? '/admin/leaves' : '/staff/leave',
        signOff: 'Topclues Solutions HR Desk',
      };

    case 'LEAVE_HR_APPROVED':
      return {
        subject:
          role === 'SUPER_ADMIN'
            ? `Action Required: Leave Approved by HR — Final CEO Approval Needed`
            : role === 'HR'
            ? `Leave Progress: Forwarded to CEO for Final Approval`
            : `Leave Update: Approved by HR (Awaiting CEO)`,
        badge: 'HR Approved',
        badgeColor: '#0369a1',
        badgeBg: '#e0f2fe',
        heading:
          role === 'SUPER_ADMIN'
            ? 'Leave Request Awaiting Final CEO Approval'
            : role === 'HR'
            ? 'Leave Approved by HR & Sent to CEO'
            : 'Your Leave Was Approved by HR',
        intro:
          role === 'SUPER_ADMIN'
            ? 'HR has reviewed and approved this leave request (Step 1). Please review for your final approval (Step 2).'
            : role === 'HR'
            ? 'This leave request has been approved by HR and forwarded to the CEO for final approval.'
            : 'HR has approved your leave request. It has been forwarded to the CEO for final confirmation.',
        ctaLabel: role === 'SUPER_ADMIN' ? 'Final Approve / Not Approve' : 'Track Leave Status',
        ctaPath: isManagement ? '/admin/leaves' : '/staff/leave',
        signOff: 'Topclues Solutions HR Desk',
      };

    case 'LEAVE_CEO_APPROVED':
    case 'LEAVE_APPROVED':
      return {
        subject:
          role === 'STAFF'
            ? `Leave Approved — Topclues Solutions`
            : `Leave Final Approved by CEO — Topclues Solutions`,
        badge: 'Final Approved',
        badgeColor: '#047857',
        badgeBg: '#d1fae5',
        heading:
          role === 'STAFF'
            ? 'Your Leave Request Has Been Approved'
            : 'Leave Request Final Approved',
        intro:
          role === 'STAFF'
            ? 'Good news — your leave request has received final approval from the CEO. Please ensure a smooth handover before your time off.'
            : 'This leave request has received final CEO approval and the staff member has been notified.',
        ctaLabel: 'View Leave Calendar',
        ctaPath: isManagement ? '/admin/leaves' : '/staff/leave',
        signOff: 'Topclues Solutions HR & Leadership',
      };

    case 'LEAVE_REJECTED':
      return {
        subject: `Leave Request Update — Not Approved`,
        badge: 'Not Approved',
        badgeColor: '#be123c',
        badgeBg: '#ffe4e6',
        heading: 'Leave Request Not Approved',
        intro: isManagement
          ? 'A leave request has been marked Not Approved. Details are below.'
          : 'Your leave request could not be approved at this time. Please see the details below.',
        ctaLabel: 'View Leave Details',
        ctaPath: isManagement ? '/admin/leaves' : '/staff/leave',
        signOff: 'Topclues Solutions HR Desk',
      };

    case 'LEAVE_CANCELLED':
      return {
        subject: `Leave Cancelled — ${row.title}`,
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
        subject: `${row.title} — Topclues Solutions`,
        badge:
          row.type === 'LEAVE_HANDOVER_CANCELLED'
            ? 'Handover Cancelled'
            : row.type === 'LEAVE_HANDOVER_COMPLETED'
            ? 'Handover Completed'
            : row.type === 'LEAVE_HANDOVER_ACKNOWLEDGED'
            ? 'Handover Acknowledged'
            : 'Leave Handover',
        badgeColor:
          row.type === 'LEAVE_HANDOVER_CANCELLED'
            ? '#475569'
            : row.type === 'LEAVE_HANDOVER_COMPLETED'
            ? '#047857'
            : '#4338ca',
        badgeBg:
          row.type === 'LEAVE_HANDOVER_CANCELLED'
            ? '#f1f5f9'
            : row.type === 'LEAVE_HANDOVER_COMPLETED'
            ? '#d1fae5'
            : '#e0e7ff',
        heading: row.title,
        intro:
          row.type === 'LEAVE_HANDOVER_ASSIGNED'
            ? 'A colleague has assigned you a leave handover task. Please review and acknowledge it in the portal.'
            : row.type === 'LEAVE_HANDOVER_CONFIRMED'
            ? 'The leave request has received final approval. Please cover your assigned handover task as scheduled.'
            : 'Here is an update regarding a leave handover task.',
        ctaLabel: isManagement ? 'View Leave & Handovers' : 'Open My Handover Tasks',
        ctaPath: isManagement ? '/admin/leaves' : '/staff/leave',
        signOff: 'Topclues Solutions HR Desk',
      };

    case 'RESIGNATION_SUBMITTED':
    case 'RESIGNATION_HR_APPROVED':
    case 'RESIGNATION_CEO_APPROVED':
    case 'RESIGNATION_REJECTED':
      return {
        subject: `Resignation Update — ${row.title}`,
        badge: row.type.includes('REJECTED') ? 'Not Approved' : 'Resignation',
        badgeColor: row.type.includes('REJECTED') ? '#be123c' : '#b45309',
        badgeBg: row.type.includes('REJECTED') ? '#ffe4e6' : '#fef3c7',
        heading: row.title,
        intro: 'Please review the resignation update below.',
        ctaLabel: 'Open Portal',
        ctaPath: isManagement ? '/admin/resignations' : '/staff/resignation',
        signOff: 'Topclues Solutions HR & Leadership',
      };

    case 'EXPENSE_SUBMITTED':
    case 'EXPENSE_APPROVED':
    case 'EXPENSE_REJECTED':
      return {
        subject: `Expense Claim — ${row.title}`,
        badge: 'Expense Claim',
        badgeColor: row.type === 'EXPENSE_REJECTED' ? '#be123c' : '#0f766e',
        badgeBg: row.type === 'EXPENSE_REJECTED' ? '#ffe4e6' : '#ccfbf1',
        heading: row.title,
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
        subject: `Bank Account Update — ${row.title}`,
        badge: 'Bank Details',
        badgeColor: row.type === 'BANK_CHANGE_REJECTED' ? '#be123c' : '#0369a1',
        badgeBg: row.type === 'BANK_CHANGE_REJECTED' ? '#ffe4e6' : '#e0f2fe',
        heading: row.title,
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
        subject: `${row.title} — Topclues Solutions`,
        badge: 'Policy & Rules Update',
        badgeColor: '#6d28d9',
        badgeBg: '#ede9fe',
        heading: row.title,
        intro: 'Please take a moment to review the updated company rules and policies below.',
        ctaLabel: 'Review Rules in Portal',
        ctaPath: isManagement ? '/admin/settings' : '/staff/terms',
        signOff: 'Topclues Solutions Management',
      };

    default:
      return {
        subject: `${row.title} — Topclues Solutions`,
        badge: 'HR Update',
        badgeColor: '#0f172a',
        badgeBg: '#f1f5f9',
        heading: row.title,
        intro: 'Here is an update from Topclues Solutions HR.',
        ctaLabel: 'Open Topclues Portal',
        ctaPath: '/',
        signOff: 'Topclues Solutions HR Team',
      };
  }
}

function buildEmailHtml(row: NotificationEmailRow, appUrl: string): { subject: string; html: string; text: string } {
  const pres = buildEmailPresentation(row);
  const greetingName = escapeHtml(row.recipient_name || 'Team');
  const message = escapeHtml(row.message || '').replace(/\n/g, '<br />');
  const cleanBase = appUrl.replace(/\/+$/, '');
  const ctaUrl = `${cleanBase}${pres.ctaPath.startsWith('/') ? pres.ctaPath : `/${pres.ctaPath}`}`;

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

  const text = `Dear ${row.recipient_name || 'Team'},\n\n${pres.intro}\n\n${row.message}\n\n${pres.ctaLabel}: ${ctaUrl}\n\nWarm regards,\n${pres.signOff}`;

  return { subject: pres.subject, html, text };
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.statusCode = 200;
    res.end('ok');
    return;
  }

  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method Not Allowed' });
    return;
  }

  const smtpHost = process.env.SMTP_HOST || 'smtp-relay.brevo.com';
  const smtpPort = Number(process.env.SMTP_PORT || '587');
  const smtpUser = process.env.SMTP_USER || '';
  const smtpPassword = process.env.SMTP_PASSWORD || '';
  const smtpFrom = process.env.SMTP_FROM || 'Topclues Solutions HR <ceo@topclues.in>';
  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '';
  const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '';

  if (!smtpUser || !smtpPassword) {
    sendJson(res, 500, { error: 'Missing SMTP_USER or SMTP_PASSWORD environment variables.' });
    return;
  }

  if (!supabaseUrl || !supabaseAnonKey) {
    sendJson(res, 500, { error: 'Missing Supabase URL or Anon Key environment variables.' });
    return;
  }

  const authHeader = String(req.headers.authorization || '');
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!token) {
    sendJson(res, 401, { error: 'Unauthorized: missing Bearer token.' });
    return;
  }

  try {
    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data: userData, error: userErr } = await supabase.auth.getUser(token);
    if (userErr || !userData?.user) {
      sendJson(res, 401, { error: 'Unauthorized: invalid session token.' });
      return;
    }

    const body = await readJsonBody(req);
    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpPort === 465,
      auth: {
        user: smtpUser,
        pass: smtpPassword,
      },
    });

    if (body.mode === 'direct') {
      const to = String(body.to || '').trim();
      const subject = String(body.subject || '').trim();
      const html = String(body.html || '');
      const text = body.text ? String(body.text) : undefined;
      const replyTo = body.replyTo ? String(body.replyTo) : undefined;

      if (!to || !subject || !html) {
        sendJson(res, 400, { error: 'Missing to, subject, or html.' });
        return;
      }

      const info = await transporter.sendMail({
        from: smtpFrom,
        to,
        replyTo,
        subject,
        html,
        text,
      });

      sendJson(res, 200, { sent: true, messageId: info.messageId });
      return;
    }

    // Default / dispatch_notifications mode
    const entityType = String(body.entityType || '').trim();
    const entityId = body.entityId ? String(body.entityId) : null;
    const sinceSeconds = Number(body.sinceSeconds || 120);

    if (!entityType) {
      sendJson(res, 400, { error: 'Missing entityType.' });
      return;
    }

    const { data: rows, error: rpcErr } = await supabase.rpc('get_notification_emails_for_entity', {
      p_entity_type: entityType,
      p_entity_id: entityId,
      p_since_seconds: sinceSeconds,
    });

    if (rpcErr) {
      sendJson(res, 500, { error: rpcErr.message });
      return;
    }

    const notifications = (rows ?? []) as NotificationEmailRow[];
    const seen = new Set<string>();
    const originHeader = String(req.headers.origin || '');
    const appUrl = process.env.APP_URL || originHeader || 'https://portal.topclues.in';

    let sentCount = 0;
    const errors: string[] = [];

    for (const row of notifications) {
      const email = (row.recipient_email || '').trim().toLowerCase();
      if (!email || !email.includes('@')) continue;

      const dedupKey = `${email}:${row.type}:${row.entity_id}`;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);

      try {
        const { subject, html, text } = buildEmailHtml(row, appUrl);
        await transporter.sendMail({
          from: smtpFrom,
          to: email,
          subject,
          html,
          text,
        });
        sentCount += 1;
      } catch (mailErr) {
        errors.push(`${email}: ${mailErr instanceof Error ? mailErr.message : 'Send failed'}`);
      }
    }

    sendJson(res, 200, { sent: sentCount, total: seen.size, errors });
  } catch (err) {
    sendJson(res, 500, {
      error: err instanceof Error ? err.message : 'Failed to send email via Brevo SMTP.',
    });
  }
}
