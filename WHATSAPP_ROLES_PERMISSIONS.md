# WhatsApp Message - Roles & Permissions

Copy the text inside the block below and send it on WhatsApp.

```text
*Topclues HR Portal - Roles & Permissions Update*

We are adding a proper permission system so every person sees only what they need.

*1. Super Admin (Owner)*
- Logins: ceo@topclues.in and dbagada910@gmail.com
- Full access to everything.
- Can create new roles and tick/untick permissions for HR and Staff.
- This is the only role that can change access.

*2. HR Manager*
- Runs daily HR work: staff records, payroll, attendance, leave, salary slips, reports.
- Cannot change roles or permissions.
- Cannot reopen a finalized payroll.
- Cannot see audit logs or reveal full bank details unless the Super Admin allows it.
- Access can be adjusted anytime by the Super Admin.

*3. Staff Employee*
- Self-service only.
- Can see own salary slips, salary history, profile, leave and resignation.
- Cannot see other staff data or payroll.

*What the Super Admin can control*
- Open Roles & Permissions directly from the dashboard or from Company Settings.
- Create roles (for example: Manager, Finance, Auditor).
- Give or remove each permission with a simple checklist.
- Assign a role to any email.
- See exactly what each person can access.

*Default safety rules*
- Super Admin always has all access.
- HR starts with the normal daily-work permissions.
- Sensitive actions (bank details, audit logs, payroll reopen, role changes) stay with the Super Admin unless deliberately shared.
- Every change is recorded in the audit trail.

*Why this helps*
- Staff data stays private.
- HR can work without touching owner-only settings.
- You can add or remove access in seconds, without a developer.
- Mistakes and misuse are traceable.

*Please confirm*
1. Is the default HR access above correct?
2. Do you want HR to see audit logs, or keep that Owner-only?
3. Do you want any extra roles now (Manager / Finance / Auditor)?

Once you confirm, we will enable the role management screen.
```

---

## Short version (for quick WhatsApp follow-up)

```text
*Roles & Permissions - Quick Summary*

- Super Admin (Owner): full control, can create roles and set permissions.
- HR: daily HR and payroll work. No role changes, no payroll reopen, no audit logs or full bank details by default.
- Staff: own salary, leave and profile only.

The Super Admin can open Roles & Permissions from the dashboard or Settings, tick or untick access anytime, and every change is logged.

Please confirm the HR defaults and whether you need extra roles like Manager, Finance or Auditor.
```

---

## Internal notes (do not send to client)

- Full technical plan: `ROLES_PERMISSIONS_PLAN.md`
- Permission catalog and defaults: `PERMISSION_MATRIX.md`
- No code has been changed yet. This message is for client confirmation.
- Dashboard entry point: a Super Admin-only "Access Control" card and header quick action open the same Roles & Permissions screen as Company Settings. HR and Staff do not see it.
- Proposed defaults to confirm:
  - HR gets `settings.view` (read-only) but not `audit.view`.
  - Bank reveal and payout export stay Super Admin only by default.
  - `payroll.reopen`, `roles.manage`, and `resignation.review_ceo` stay non-delegable.
  - One role per email for now; custom roles and multiple roles can be added later.
- Current gaps this will close:
  - HR can currently open Audit Logs and Company Settings because the sidebar "Admin" badge is not enforced.
  - Most management writes use a shared management check instead of per-action permissions.
  - Staff directory actions are not individually gated.
