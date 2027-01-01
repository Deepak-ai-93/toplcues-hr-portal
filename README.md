# Topclues Solutions – HR & Payroll Portal

Internal HR, Leave, Attendance, Expense Claims, Exit Management, and Payroll Portal for **Topclues Solutions**, built with React 19, TypeScript, Vite, Supabase, and Vercel.

---

## How the Portal Works

```text
Staff applies / punches / submits claims
              │
              ▼
   Step 1: HR Review (PENDING → HR_APPROVED / REJECTED)
              │
              ▼
   Step 2: CEO Final Approval (HR_APPROVED → APPROVED / REJECTED)
              │
              ▼
 Auto-sync to Monthly Payroll (Active Employees Only) + Points + Notifications
              │
              ▼
 Finalize Period → Generate A4 PDF Salary Slips → Dispatch Emails / Bank Excel
```

### Roles & Access
Roles are stored in `public.user_roles` and enforced server-side with **Supabase Row Level Security (RLS)** and `security definer` RPCs:

| Role | Access |
|---|---|
| **Super Admin (CEO)** | Full control over staff, payroll periods (finalize/reopen), rules, terms, final approvals, bank-account exports, and audit logs. |
| **HR** | Manage staff, attendance, draft payroll, first-step approvals (leaves, claims, resignations, bank change requests, handovers), and reports. Cannot change system rules/terms or reopen finalized payroll. |
| **Staff** | Self-service access strictly to their own profile, attendance, leave requests/handovers, expense claims, live salary estimate, published salary slips, points, terms, and resignation/exit documents. |

---

## Core Modules

- **Staff Management** — Active staff directory, department management, **Old Staff** archive, CV & documents, outsourcing flag (excluded from points leaderboard), and bank change request workflow.
- **Monthly Payroll & Old Staff Archive** — Active-only monthly payroll entry (`December 2026` onward, auto-rolling forward every month), deterministic calculations, separate **Old Staff** tab for read-only historical payroll & slips, **Finalize / Reopen** locking, and **Active-Only `.xlsx` Excel export** (with `Bank Account Number` column restricted to `SUPER_ADMIN`, masked at rest).
- **Salary Slips & Email** — A4 vector PDF slips (`jspdf`) with company branding, earnings/deductions breakdown, Indian currency words, bulk ZIP download, and Brevo SMTP delivery via `/api/send-email`.
- **Leave Management** — Two-step `HR → CEO` approval, 7:00 PM IST short-notice cutoff, automatic multi-day split into paid slot + LWP, hourly leaves (0.5–4 hrs, max 4/month), colleague handover assignments/reminders, leave calendar, and two-step cancellation requests.
- **Expense & Incentive Claims** — Supports overtime/extra hours, holiday days/hours, outdoor days, night stays, fuel, food, incentives, and other expenses. Date selection is locked to the **current month (IST)** on both frontend and backend while keeping historical claims unchanged.
- **Topclues WorkTime (PWA Attendance)** — Mobile-friendly face-recognition attendance punching (`@vladmandic/face-api`) with PIN fallback, daily attendance summaries, late/break/OT tracking, and HR review flags.
- **Performance Points** — Automated positive/negative point tracking for on-time days, overtime, outdoor/holiday duty, EL/LWP, late days, and early/extra break hours (outsourced staff excluded).
- **Resignation, Exit Docs & Rejoin** — HR → CEO Last Working Date (LWD) approval, 5-day IST exit document download window (enforced by UI and RLS/Storage), automatic post-LWD restricted exit-portal mode, and cooldown-gated rejoin requests.
- **Notifications & Web Push** — Real-time in-app notifications, email notifications, and background browser push via PWA service worker.

---

## Active Payroll Rules Summary

All calculations live deterministically in [`src/lib/payrollCalculator.ts`](src/lib/payrollCalculator.ts):

- **Per-day salary:** `Monthly Salary ÷ Days in Month (28/29/30/31)`
- **Paid leave:** `1 day/month` total shared slot (`CL` or `EL` — subject to HR policy updates)
- **LWP deduction:** `1× per-day salary` per day
- **Excess EL deduction:** `1.5× per-day salary` per day
- **Late arrivals:** `10 min` daily grace, `2` free lates/month, `0.5 day` deducted per `2` extra lates
- **Extra break / early leave / hourly leave:** `₹50/hr`
- **Overtime (extra hours):** `₹100/hr` (min 30 min)
- **Holiday duty:** `1.5× per-day salary` (full/half day) or `₹150/hr` (hourly)
- **Outdoor / outstation:** `₹250/day` + `₹500/night stay`

See [`HR_RULES_AND_POLICY.md`](HR_RULES_AND_POLICY.md) and [`PAYROLL_CALCULATION_GUIDE.md`](PAYROLL_CALCULATION_GUIDE.md) for full details.

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons, PWA (`vite-plugin-pwa`)
- **Backend / Database:** Supabase (Postgres, Auth, RLS, RPCs, Storage, Edge Functions)
- **Exports & Mail:** `jspdf`, `xlsx`, `jszip`, Brevo SMTP (`api/send-email.ts`)
- **Hosting:** Vercel

---

## Local Development

```bash
npm install
npm run dev
```

Create a local `.env` from [`.env.example`](.env.example):

```env
VITE_SUPABASE_URL="https://<project-ref>.supabase.co"
VITE_SUPABASE_ANON_KEY="sb_publishable_..."
SUPABASE_DB_URL="postgresql://postgres.<project-ref>:<password>@<region>.pooler.supabase.com:5432/postgres"
VITE_VAPID_PUBLIC_KEY="<vapid-public-key>"
```

Server/email variables (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`) are configured in Vercel / Supabase secrets and never committed.

### Common Commands

```bash
npm run lint    # TypeScript check (tsc --noEmit)
npm test        # Unit tests (payroll, leave, points, attendance, resignation, etc.)
npm run build   # Production build + PWA service worker

# Supabase migrations
npx supabase db push --db-url "$SUPABASE_DB_URL"
npx supabase migration new <change_name>
```

---

## Deployment (Vercel)

1. Push to `main` on GitHub — Vercel builds automatically with Vite (`npm run build` → `dist`).
2. Configure environment variables in Vercel (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_VAPID_PUBLIC_KEY`, `SMTP_*`).
3. Add your production domain to **Supabase → Authentication → URL Configuration**.
4. For a separate client demo instance, see [`supabase/demo/README.md`](supabase/demo/README.md) (never enable `VITE_ENABLE_DEMO_LOGIN` on production).

---

## Project Structure

```text
api/            # Serverless email endpoint (Brevo SMTP)
public/         # Static assets, PWA icons, face-api model weights
src/
  components/   # Shared UI, modals, layouts, leave/staff/payroll components
  lib/          # Supabase API layer + pure deterministic calculators & unit tests
  pages/
    admin/      # Super Admin & HR portal pages
    staff/      # Staff self-service portal pages
    worktime/   # WorkTime face-attendance kiosk/PWA pages
supabase/
  functions/    # Supabase Edge Functions (email & push notifications)
  migrations/   # Postgres schema, RLS policies, and RPC migrations
```
