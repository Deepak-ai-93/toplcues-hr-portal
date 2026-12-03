# Roles & Permissions Plan

Status: Proposal for review (no code changes yet)
Owner: Super Admin (CEO / `dbagada910@gmail.com`)
Scope: Web app, Supabase RLS, RPCs, and Super Admin UI

---

## 1. Goal

Replace the current three hard-coded roles (`SUPER_ADMIN`, `HR`, `STAFF`) with a permission-based access control model where:

- `SUPER_ADMIN` always has every permission.
- `HR` and `STAFF` have different, editable permission sets.
- Super Admin can create roles, grant/revoke permissions, and assign roles to users.
- Every permission is enforced in the database (RLS/RPC), not only in the UI.
- Sensitive actions (role management, payroll reopen, bank reveal, audit logs) stay tightly controlled.

Non-goals for phase 1: multi-tenant companies, per-record permission rules, and SSO/SCIM.

---

## 2. Current state (audit summary)

### Role model today

| Item | Current behavior |
|---|---|
| Roles | `SUPER_ADMIN`, `HR`, `STAFF` |
| Storage | `public.user_roles(email PK, role CHECK IN ('SUPER_ADMIN','HR'))` |
| STAFF resolution | Active row in `public.staff` matched by `google_email` |
| SUPER_ADMIN seed | `ceo@topclues.in`, `dbagada910@gmail.com` |
| HR seed | `unicorn@topclues.in`, `marketing@topclues.in` |
| Helpers | `role_for_email()`, `my_role()`, `is_super_admin()`, `is_hr()`, `is_management()` |
| Granularity | None. Almost all management writes are allowed by `is_management()` |

### Gaps found

1. Sidebar `adminOnly` is cosmetic. `Sidebar.tsx` renders the badge but does not filter items, and `App.tsx` has no admin-only route guard. HR can open Audit Logs and Company Settings.
2. `StaffListPage` declares `isSuperAdmin` but never uses it. HR can add/edit/deactivate staff, revise salary, submit resignations on behalf, and trigger bank reveal under `is_management()` RLS.
3. `audit_logs` are readable by any management user. `AuditLogsPage` has no role gate.
4. Bank reveal and payout export are audit-logged but currently simulated; the real vault (`staff_private`) is service-role only.
5. Staff can read their own payroll records across all statuses, including Draft/Calculated.
6. Only `reopen_payroll_period`, terms, company settings, payroll rules, and `user_roles` writes are Super Admin at both UI and DB level.
7. There is no permission catalog, no per-action capability checks, no route guard, and no effective-permission view.

### What already works

- Payroll reopen is Super Admin in UI and RPC.
- Terms, company settings, payroll rules, and user-role writes are Super Admin in UI and RLS.
- Resignation approval is correctly two-stage: HR then Super Admin.
- Staff self-service reads are scoped by RLS to the signed-in staff record.

---

## 3. Target model

### Concepts

| Concept | Description |
|---|---|
| Role | Named bundle of permissions. Built-ins: `SUPER_ADMIN`, `HR`, `STAFF`. Super Admin can add custom roles. |
| Permission | Stable key such as `staff.edit` or `payroll.finalize`. Seeded and versioned in code + DB. |
| Role permission | Which permissions a role has. Editable by Super Admin only. |
| User role | Which role is assigned to an email. One role per email in phase 1. |
| Effective permission | `SUPER_ADMIN` = all. Otherwise the union of the assigned role's permissions. |

### Design rules

1. Deny by default. A missing grant means no access.
2. The database is the source of truth. The UI only hides/disables controls.
3. `SUPER_ADMIN` is immutable: cannot be deleted, renamed, or have permissions removed.
4. Some permissions are non-delegable and always Super Admin only:
   - `roles.manage`
   - `roles.assign_super_admin`
   - `payroll.reopen` (recommended; can be revisited)
5. Protected accounts: `ceo@topclues.in` and `dbagada910@gmail.com` are seeded Super Admins. The system must never allow removing the last Super Admin.
6. All role/permission changes are audited with before/after values.
7. Email matching is case-insensitive and trimmed.

---

## 4. Roles

### 4.1 SUPER_ADMIN (system, immutable)

- Has every permission, including future ones.
- Only Super Admin can grant/revoke roles and permissions.
- Seeded for `ceo@topclues.in` and `dbagada910@gmail.com`.
- Cannot be deleted, demoted, or left as the only Super Admin being removed.

### 4.2 HR (system, editable defaults)

Recommended default grants:

- Dashboard, staff directory (view/create/edit/deactivate/reactivate), salary history view/manage.
- Payroll view, create period, edit attendance, save records, calculate, finalize, export.
- Leave view/review/update record.
- Resignation view and HR-stage review.
- Salary slip view/generate/download/email.
- Email queue view/retry.
- Reports view/export (standard).
- Excel/CSV import.
- Terms view.
- Company settings view (read-only).

Not granted by default (can be granted explicitly):

- Audit logs view/export.
- Bank details reveal.
- Bank payout export.
- Company settings manage.
- Terms manage.
- Payroll reopen.
- Role management (non-delegable, never granted).

### 4.3 STAFF (system, self-service)

- Staff users are resolved from `public.staff` by email; they do not need a `user_roles` row.
- Permissions represent self-service capabilities only:
  - View own dashboard, profile, salary history, terms, help.
  - Apply/cancel own leave.
  - Submit/withdraw own resignation.
  - Request own bank change.
- Staff never receive management permissions.

### 4.4 Custom roles (optional, phase 2)

Examples: `MANAGER`, `PAYROLL_OFFICER`, `AUDITOR`, `FINANCE`.

- Created by Super Admin from a permission template.
- Can be assigned to any non-protected email.
- Cannot be granted `roles.manage` or `roles.assign_super_admin`.
- Useful for delegating only reports, only imports, or read-only audit access.

---

## 5. Permission catalog

Full key list, descriptions, default grants, and page/API mapping are in `PERMISSION_MATRIX.md`.

Groups:

- `dashboard.*`
- `staff.*`
- `payroll.*`
- `leave.*`
- `resignation.*`
- `salary_slip.*`
- `email.*`
- `reports.*`
- `import.*`
- `terms.*`
- `audit.*`
- `settings.*`
- `roles.*`
- `self.*`

Naming rules:

- `<domain>.<action>` in lowercase snake case, e.g. `payroll.finalize`.
- Use verbs for actions: `view`, `create`, `edit`, `deactivate`, `reactivate`, `review`, `finalize`, `reopen`, `export`, `manage`, `assign`.
- `manage` implies full CRUD for that domain only when explicitly documented.

---

## 6. Data model (proposed SQL)

```sql
-- Permission catalog (seeded by migration, read-only to clients)
create table public.permissions (
  key text primary key,
  label text not null,
  group_key text not null,
  description text not null default '',
  is_sensitive boolean not null default false,
  is_delegable boolean not null default true,
  sort_order int not null default 0
);

-- Roles
create table public.roles (
  key text primary key,
  name text not null,
  description text not null default '',
  is_system boolean not null default false,
  is_editable boolean not null default true,
  rank int not null default 100,
  created_at timestamptz not null default now()
);

-- Role -> permissions
create table public.role_permissions (
  role_key text not null references public.roles(key) on delete cascade,
  permission_key text not null references public.permissions(key) on delete cascade,
  granted_by text,
  granted_at timestamptz not null default now(),
  primary key (role_key, permission_key)
);

-- Existing user_roles: keep email PK, replace free-text role with FK to roles.key
-- Migration approach:
--   1. Seed roles with keys SUPER_ADMIN, HR, STAFF.
--   2. Drop old CHECK on user_roles.role, add FK user_roles.role -> roles.key.
--   3. Keep column name `role` to avoid breaking existing code initially.
```

Notes:

- One role per email in phase 1 keeps the existing `email` primary key and `role_for_email()` contract.
- Multi-role support (composite key) can be added later without changing permission checks.
- Permission keys are code-owned. Migrations seed/update them; the UI only toggles role grants.

---

## 7. Authorization functions

```sql
-- True for SUPER_ADMIN or when the role has the permission.
create or replace function public.has_permission(p_key text)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select
    public.is_super_admin()
    or exists (
      select 1
      from public.user_roles ur
      join public.role_permissions rp on rp.role_key = ur.role
      where lower(ur.email) = public.jwt_email()
        and rp.permission_key = p_key
    );
$$;
```

- `is_super_admin()` stays as the owner check.
- `is_hr()` can remain for the two-stage resignation flow but should be complemented by stage-specific permissions.
- `my_permissions()` returns a text array for the frontend so the UI does not need to infer access.
- Cache the permission list in the client for the session; refresh on role change or re-login.

RLS policies become explicit per action, for example:

```sql
create policy staff_insert on public.staff
  for insert to authenticated
  with check (public.has_permission('staff.create'));
```

---

## 8. Enforcement map

Detailed table-by-table mapping is in `PERMISSION_MATRIX.md`. Summary:

| Area | Enforcement |
|---|---|
| Staff directory | `staff.view`, `staff.create`, `staff.edit`, `staff.deactivate`, `staff.reactivate` |
| Salary history | `staff.salary_history.view`, `staff.salary_history.manage` |
| Bank reveal / payout export | `staff.bank_details.reveal`, `reports.export_bank_payout` (sensitive, audited) |
| Payroll | `payroll.view`, `payroll.period.create`, `payroll.attendance.edit`, `payroll.records.save`, `payroll.calculate`, `payroll.finalize`, `payroll.reopen`, `payroll.export` |
| Leave | `leave.view`, `leave.review`, `leave.update_record` |
| Resignation | `resignation.view`, `resignation.review_hr`, `resignation.review_ceo` |
| Salary slips | `salary_slip.view`, `salary_slip.generate`, `salary_slip.download`, `salary_slip.email` |
| Email queue | `email.view`, `email.retry` |
| Reports | `reports.view`, `reports.export`, `reports.export_bank_payout` |
| Import | `import.view`, `import.run` |
| Terms | `terms.view`, `terms.manage` |
| Audit logs | `audit.view`, `audit.export` |
| Settings | `settings.view`, `settings.manage` |
| Roles | `roles.view`, `roles.manage`, `roles.assign_super_admin` |
| Staff self-service | Owner checks in RLS + `self.*` for UI |

Important: `has_permission()` must be used in RPCs too, not only in table policies:

- `review_leave()` -> `leave.review`
- `review_resignation()` -> `resignation.review_hr` for `PENDING_HR`, `resignation.review_ceo` for `PENDING_CEO`
- `reopen_payroll_period()` -> `payroll.reopen`
- `update_leave_record()` -> `leave.update_record`
- `reactivate_staff()` -> `staff.reactivate`
- `apply_leave()`, `cancel_leave()`, `submit_resignation()`, `withdraw_resignation()`, bank change request -> owner checks stay mandatory.

---

## 9. Frontend architecture

1. `PermissionProvider` (inside `AuthProvider`):
   - Loads `my_role()` and `my_permissions()` after login.
   - Exposes `can(key)`, `canAny(keys)`, `canAll(keys)`, `role`, `permissions`.
   - `SUPER_ADMIN` short-circuits to `true`.
2. `PermissionGate` component:
   - Props: `permission`, optional `fallback`.
   - Used for buttons, menu items, page sections.
3. Route guard in `App.tsx`:
   - Replace the binary management/staff split with per-tab permission requirements.
   - Render a 403 page instead of silently redirecting.
4. Sidebar:
   - Filter nav items by `item.permission`.
   - Remove cosmetic `adminOnly`; use real permissions.
5. Dashboard entry point:
   - Add a Super Admin-only "Access Control" card and a header quick action on `DashboardPage`.
   - Show role count, assigned users, custom role count, and the latest role/permission change.
   - The CTA opens the same Roles & Permissions screen as Company Settings.
   - Hide the card and quick action from HR and Staff.
6. Action buttons:
   - Hide or disable with a tooltip when the user lacks the permission.
   - Always keep the DB check; UI is convenience only.
7. Staff portal:
   - Keep separate self-service routes, still guarded by role `STAFF`.

Suggested tab -> permission map:

| Tab | Required permission |
|---|---|
| `dashboard` | `dashboard.view` |
| `staff` | `staff.view` |
| `payroll` | `payroll.view` |
| `leave-requests` | `leave.view` |
| `resignation-requests` | `resignation.view` |
| `salary-slips` | `salary_slip.view` |
| `email-history` | `email.view` |
| `reports` | `reports.view` |
| `excel-import` | `import.view` |
| `terms` | `terms.view` |
| `audit-logs` | `audit.view` |
| `settings` | `settings.view` |
| `roles-permissions` (from Dashboard or Settings) | `roles.view` |

---

## 10. Super Admin role management UI

Add one "Roles & Permissions" screen reachable from two places:

- Dashboard: a Super Admin-only "Access Control" card plus a header quick action next to "Manage Payroll Inputs".
- Company Settings: a "Roles & Permissions" section/tab.
- Both entry points open the same screen; permissions are enforced server-side.

Screen contents:

- Role list: built-in and custom, with user counts.
- Create custom role: name, key (auto-generated), description, copy-from template.
- Permission matrix: grouped checkboxes; disabled for `SUPER_ADMIN`; non-delegable rows locked.
- Assign role: email lookup, current role, new role, confirmation.
- Effective permissions preview for a selected email.
- Guardrails:
  - Cannot delete `SUPER_ADMIN`.
  - Cannot demote the last Super Admin.
  - Cannot grant non-delegable permissions.
  - Cannot assign `SUPER_ADMIN` unless the actor is Super Admin and the target is protected/approved.
- Every change writes an audit log: `ROLE_CREATED`, `ROLE_UPDATED`, `ROLE_DELETED`, `ROLE_ASSIGNED`, `PERMISSION_GRANTED`, `PERMISSION_REVOKED`.

---

## 11. Security guardrails

1. Deny by default in RLS; no `is_management()` shortcuts for sensitive writes.
2. Service-role key never used in the browser.
3. Role changes are Super Admin only, enforced in RLS and RPC.
4. Last Super Admin protection in DB (trigger or RPC check).
5. Sensitive permissions (`payroll.reopen`, `staff.bank_details.reveal`, `reports.export_bank_payout`, `audit.view`, `settings.manage`) default off for HR and require explicit grant.
6. Audit insert remains available to authenticated users for system events, but audit read requires `audit.view`.
7. Permission cache invalidated on login, role change, and token refresh.
8. Email normalization: `lower(trim(email))` everywhere.
9. No permission escalation via direct table writes: `role_permissions` and `user_roles` writes require `roles.manage` (non-delegable).
10. RLS tests run as each role with real JWTs before rollout.

---

## 12. Migration and rollout phases

### Phase 1 - Database foundation

- Create `permissions`, `roles`, `role_permissions`.
- Seed `SUPER_ADMIN`, `HR`, `STAFF` and the permission catalog.
- Extend `user_roles` with FK to `roles.key`; keep `role` column.
- Add `has_permission()`, `my_permissions()`, and last-Super-Admin protection.
- Backfill existing HR/STAFF users.

### Phase 2 - RLS and RPC enforcement

- Replace `is_management()` policies table by table with `has_permission(...)`.
- Update RPC guards for leave, resignation, payroll reopen, staff reactivation, bank change review.
- Add regression tests for each role and each sensitive action.

### Phase 3 - Frontend permissions

- Add `PermissionProvider`, `PermissionGate`, `usePermissions`.
- Add per-tab route guard and 403 page.
- Filter sidebar and gate action buttons.
- Remove cosmetic `adminOnly` usage.

### Phase 4 - Super Admin UI

- Roles & Permissions screen with matrix, assignment, and effective preview.
- Dashboard "Access Control" card and header quick action, both Super Admin only.
- Company Settings entry point to the same screen.
- Audit events for all changes.
- Confirmation dialogs for sensitive grants.

### Phase 5 - Hardening

- RLS test matrix (SUPER_ADMIN, HR, STAFF, custom role, anonymous).
- Penetration checks for direct API calls with the anon key.
- Documentation and admin runbook.
- Optional custom roles and multi-role support.

---

## 13. Test plan / acceptance criteria

- SUPER_ADMIN can access every page and action.
- SUPER_ADMIN can open Roles & Permissions from both the Dashboard and Company Settings.
- HR and Staff do not see the Dashboard "Access Control" card or quick action.
- HR cannot access Audit Logs unless `audit.view` is granted.
- HR cannot open Settings in edit mode unless `settings.manage` is granted.
- HR cannot reveal bank details or export payout files by default.
- HR can create/edit/deactivate staff, run and finalize payroll, review leave, and review the HR stage of resignations.
- STAFF can only read/write their own records through self-service routes; direct API calls that request another staff member's data return zero rows.
- Direct REST calls to `user_roles` / `role_permissions` writes fail for HR and STAFF.
- Removing the last Super Admin is rejected by the database.
- Revoking a permission takes effect immediately after the next permission refresh.
- Every role/permission change appears in `audit_logs`.
- `npm run lint`, `npm run build`, and the test suite pass.

---

## 14. Open decisions (confirm before implementation)

1. Should HR see Company Settings read-only by default? (Recommended: yes, `settings.view`.)
2. Should HR see Audit Logs by default? (Recommended: no; grant only on request.)
3. Should `payroll.reopen` be permanently Super Admin only? (Recommended: yes.)
4. Should bank reveal and payout export be Super Admin only by default? (Recommended: yes.)
5. Do you want custom roles beyond HR and STAFF (e.g., Manager, Finance, Auditor)? (Recommended: build support in phase 2.)
6. One role per email for now, or multiple roles per email? (Recommended: one role now, multi-role later.)

---

## 15. Files referenced by this plan

- `src/App.tsx` - route/tab guard.
- `src/components/layout/Sidebar.tsx` - nav filtering.
- `src/lib/authContext.tsx` - role resolution and session.
- `src/lib/api.ts` - data access and role APIs.
- `src/types/index.ts` - `UserRole`, `UserRoleEntry`.
- `src/pages/admin/CompanySettingsPage.tsx` - current role management UI.
- `src/pages/admin/DashboardPage.tsx` - add the Super Admin Access Control card and quick action.
- `src/pages/admin/StaffListPage.tsx` - unused `isSuperAdmin` gate.
- `src/pages/admin/PayrollEntryPage.tsx` - reopen guard.
- `src/pages/admin/ResignationRequestsPage.tsx` - two-stage approval.
- `supabase/migrations/20261103110000_database_managed_roles.sql` - role helpers.
- `supabase/migrations/20261102162000_init_schema.sql` - RLS baseline.
- `supabase/migrations/20261203100000_cutoff_immutability_and_rate_history.sql` - RPC guards.
