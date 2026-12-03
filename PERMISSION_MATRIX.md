# Permission Matrix

Companion to `ROLES_PERMISSIONS_PLAN.md`.
Legend: Y = granted by default, - = not granted by default (can be granted unless non-delegable), S = sensitive, ND = non-delegable, Self = owner-scoped only.

---

## 1. Built-in roles

| Role key | Name | Editable | Assignment |
|---|---|---|---|
| `SUPER_ADMIN` | Super Admin | No (all permissions) | `ceo@topclues.in`, `dbagada910@gmail.com` (protected) |
| `HR` | HR Manager | Yes, by Super Admin | Emails assigned by Super Admin |
| `STAFF` | Staff Employee | Yes, self-service only | Resolved from active `public.staff.google_email` |

Custom roles can be added in phase 2. They may receive any delegable permission but never `roles.manage`, `roles.assign_super_admin`, or `payroll.reopen`.

---

## 2. Permission catalog and defaults

### Dashboard

| Key | Label | SUPER_ADMIN | HR | STAFF | Sensitive | Delegable |
|---|---|---|:---:|:---:|:---:|:---:|
| `dashboard.view` | View management dashboard | Y | Y | - | No | Yes |

### Staff directory

| Key | Label | SUPER_ADMIN | HR | STAFF | Sensitive | Delegable |
|---|---|---|:---:|:---:|:---:|:---:|
| `staff.view` | View staff directory and profiles | Y | Y | - | No | Yes |
| `staff.create` | Add staff members | Y | Y | - | No | Yes |
| `staff.edit` | Edit staff master data | Y | Y | - | No | Yes |
| `staff.deactivate` | Deactivate / mark staff left | Y | Y | - | S | Yes |
| `staff.reactivate` | Rejoin / reactivate staff | Y | Y | - | S | Yes |
| `staff.salary_history.view` | View salary revisions | Y | Y | - | S | Yes |
| `staff.salary_history.manage` | Add salary revisions | Y | Y | - | S | Yes |
| `staff.bank_details.view` | View masked bank details | Y | Y | - | S | Yes |
| `staff.bank_details.reveal` | Reveal full bank details | Y | - | - | S | Yes |
| `staff.bank_change.review` | Approve/reject bank change requests | Y | Y | - | S | Yes |
| `staff.resignation.submit_on_behalf` | Submit resignation for a staff member | Y | Y | - | S | Yes |

### Payroll

| Key | Label | SUPER_ADMIN | HR | STAFF | Sensitive | Delegable |
|---|---|---|:---:|:---:|:---:|:---:|
| `payroll.view` | View payroll periods and records | Y | Y | - | S | Yes |
| `payroll.period.create` | Create payroll periods | Y | Y | - | No | Yes |
| `payroll.attendance.edit` | Edit attendance inputs | Y | Y | - | No | Yes |
| `payroll.records.save` | Save payroll records | Y | Y | - | S | Yes |
| `payroll.calculate` | Calculate / recalculate payroll | Y | Y | - | S | Yes |
| `payroll.finalize` | Finalize / lock a payroll period | Y | Y | - | S | Yes |
| `payroll.reopen` | Reopen a finalized period | Y | - | - | S | ND |
| `payroll.export` | Export payroll data | Y | Y | - | S | Yes |
| `payroll.rate_history.view` | View rate history | Y | Y | - | No | Yes |
| `payroll.rate_history.manage` | Add rate history entries | Y | - | - | S | Yes |

### Leave

| Key | Label | SUPER_ADMIN | HR | STAFF | Sensitive | Delegable |
|---|---|---|:---:|:---:|:---:|:---:|
| `leave.view` | View leave requests | Y | Y | - | No | Yes |
| `leave.review` | Approve/reject leave | Y | Y | - | No | Yes |
| `leave.update_record` | Edit leave records | Y | Y | - | S | Yes |

### Resignation

| Key | Label | SUPER_ADMIN | HR | STAFF | Sensitive | Delegable |
|---|---|---|:---:|:---:|:---:|:---:|
| `resignation.view` | View resignation requests | Y | Y | - | S | Yes |
| `resignation.review_hr` | Review HR-stage resignations | Y | Y | - | S | Yes |
| `resignation.review_ceo` | Review CEO-stage resignations | Y | - | - | S | ND |
| `resignation.withdraw_any` | Withdraw any resignation request | Y | - | - | S | Yes |

### Salary slips

| Key | Label | SUPER_ADMIN | HR | STAFF | Sensitive | Delegable |
|---|---|---|:---:|:---:|:---:|:---:|
| `salary_slip.view` | View generated slips | Y | Y | - | S | Yes |
| `salary_slip.generate` | Generate / regenerate slips | Y | Y | - | S | Yes |
| `salary_slip.download` | Download / print slips | Y | Y | - | S | Yes |
| `salary_slip.email` | Email slips to staff | Y | Y | - | S | Yes |

### Email queue

| Key | Label | SUPER_ADMIN | HR | STAFF | Sensitive | Delegable |
|---|---|---|:---:|:---:|:---:|:---:|
| `email.view` | View email delivery queue | Y | Y | - | S | Yes |
| `email.retry` | Retry failed emails | Y | Y | - | S | Yes |

### Reports

| Key | Label | SUPER_ADMIN | HR | STAFF | Sensitive | Delegable |
|---|---|---|:---:|:---:|:---:|:---:|
| `reports.view` | View reports | Y | Y | - | S | Yes |
| `reports.export` | Export standard reports | Y | Y | - | S | Yes |
| `reports.export_bank_payout` | Export bank payout file | Y | - | - | S | Yes |

### Import

| Key | Label | SUPER_ADMIN | HR | STAFF | Sensitive | Delegable |
|---|---|---|:---:|:---:|:---:|:---:|
| `import.view` | View migration/import screen | Y | Y | - | No | Yes |
| `import.run` | Run Excel/CSV import | Y | Y | - | S | Yes |

### Terms

| Key | Label | SUPER_ADMIN | HR | STAFF | Sensitive | Delegable |
|---|---|---|:---:|:---:|:---:|:---:|
| `terms.view` | View terms and policies | Y | Y | - | No | Yes |
| `terms.manage` | Create/publish/archive terms | Y | - | - | S | Yes |

### Audit

| Key | Label | SUPER_ADMIN | HR | STAFF | Sensitive | Delegable |
|---|---|---|:---:|:---:|:---:|:---:|
| `audit.view` | View audit trail | Y | - | - | S | Yes |
| `audit.export` | Export audit trail | Y | - | - | S | Yes |

### Settings

| Key | Label | SUPER_ADMIN | HR | STAFF | Sensitive | Delegable |
|---|---|---|:---:|:---:|:---:|:---:|
| `settings.view` | View company settings (read-only) | Y | Y | - | No | Yes |
| `settings.manage` | Edit company settings and payroll rules | Y | - | - | S | Yes |
| `settings.logo.manage` | Upload/replace company logo | Y | - | - | S | Yes |

### Roles

| Key | Label | SUPER_ADMIN | HR | STAFF | Sensitive | Delegable |
|---|---|---|:---:|:---:|:---:|:---:|
| `roles.view` | View roles and permissions | Y | - | - | S | Yes |
| `roles.manage` | Create/edit roles and grant permissions | Y | - | - | S | ND |
| `roles.assign_super_admin` | Assign or remove Super Admin | Y | - | - | S | ND |

### Staff self-service

These are owner-scoped. They exist so the UI can render the staff portal consistently; the real enforcement is RLS plus `auth.uid()` / `my_staff_id()`.

| Key | Label | SUPER_ADMIN | HR | STAFF |
|---|---|---|:---:|:---:|:---:|
| `self.dashboard.view` | View own dashboard | - | - | Self |
| `self.leave.apply` | Apply for own leave | - | - | Self |
| `self.leave.cancel` | Cancel own leave | - | - | Self |
| `self.resignation.submit` | Submit own resignation | - | - | Self |
| `self.resignation.withdraw` | Withdraw own resignation | - | - | Self |
| `self.salary.view` | View own salary history | - | - | Self |
| `self.profile.view` | View own profile | - | - | Self |
| `self.bank_change.request` | Request own bank change | - | - | Self |
| `self.terms.view` | View terms | - | - | Self |
| `self.help.view` | View help / contact HR | - | - | Self |

Note: The existing behavior lets an HR user who is also a staff member use the staff portal only if their resolved role is `STAFF`. Management users are redirected to the management console. Keep that behavior in phase 1.

---

## 3. Page -> permission map

| Page / tab | Read permission | Action permissions |
|---|---|---|
| `dashboard` | `dashboard.view` | Access Control card and header quick action require `roles.view` (Super Admin only by default) |
| `roles-permissions` (from Dashboard or Settings) | `roles.view` | `roles.manage`, `roles.assign_super_admin` |
| `staff` | `staff.view` | `staff.create`, `staff.edit`, `staff.deactivate`, `staff.reactivate`, `staff.salary_history.view/manage`, `staff.bank_details.view/reveal`, `staff.bank_change.review`, `staff.resignation.submit_on_behalf` |
| `payroll` | `payroll.view` | `payroll.period.create`, `payroll.attendance.edit`, `payroll.records.save`, `payroll.calculate`, `payroll.finalize`, `payroll.reopen`, `payroll.export`, `payroll.rate_history.view/manage` |
| `leave-requests` | `leave.view` | `leave.review`, `leave.update_record` |
| `resignation-requests` | `resignation.view` | `resignation.review_hr`, `resignation.review_ceo`, `resignation.withdraw_any` |
| `salary-slips` | `salary_slip.view` | `salary_slip.generate`, `salary_slip.download`, `salary_slip.email` |
| `email-history` | `email.view` | `email.retry` |
| `reports` | `reports.view` | `reports.export`, `reports.export_bank_payout` |
| `excel-import` | `import.view` | `import.run` |
| `terms` | `terms.view` | `terms.manage` |
| `audit-logs` | `audit.view` | `audit.export` |
| `settings` | `settings.view` | `settings.manage`, `settings.logo.manage`, `roles.view`, `roles.manage` |
| Staff portal (`staff-*`) | `self.*` | owner-only |

Dashboard note: the Super Admin "Access Control" card and quick action are entry points to `roles-permissions`. They must be hidden unless the user has `roles.view`. HR and Staff never see them by default.

---

## 4. API / RPC -> permission map

| API function / RPC | Domain | Required permission |
|---|---|---|
| `listStaff`, `getStaffById`, `getStaffByEmail` | Staff | `staff.view` (or self) |
| `saveStaff` | Staff | `staff.create` |
| `updateStaff` | Staff | `staff.edit` |
| `reactivateStaff` / `reactivate_staff()` | Staff | `staff.reactivate` |
| `listSalaryHistory` | Staff | `staff.salary_history.view` (or self) |
| `addSalaryHistory` | Staff | `staff.salary_history.manage` |
| `listPayrollPeriods`, `getPayrollPeriod`, `listPayrollRecords`, `getPayrollRecord` | Payroll | `payroll.view` (or self) |
| `savePayrollPeriod` | Payroll | `payroll.period.create` |
| `updatePayrollPeriod` | Payroll | `payroll.attendance.edit` |
| `savePayrollRecords`, `updatePayrollRecord` | Payroll | `payroll.records.save` |
| `recalculateOpenPayrollPeriods` | Payroll | `payroll.calculate` |
| `reopenPayrollPeriod` / `reopen_payroll_period()` | Payroll | `payroll.reopen` (ND) |
| `listPayrollRateHistory` | Payroll | `payroll.rate_history.view` |
| `insertPayrollRateHistory` | Payroll | `payroll.rate_history.manage` |
| `listLeaveRequests` | Leave | `leave.view` (or self) |
| `reviewLeave` / `review_leave()` | Leave | `leave.review` |
| `updateLeaveRecord` / `update_leave_record()` | Leave | `leave.update_record` |
| `applyLeave` / `apply_leave()` | Leave | self (`self.leave.apply`) |
| `cancelLeave` / `cancel_leave()` | Leave | self or `leave.review` |
| `listResignationRequests` | Resignation | `resignation.view` (or self) |
| `reviewResignation` / `review_resignation()` | Resignation | `resignation.review_hr` for `PENDING_HR`; `resignation.review_ceo` for `PENDING_CEO` |
| `submitResignation` / `submit_resignation()` | Resignation | self or `staff.resignation.submit_on_behalf` |
| `withdrawResignation` / `withdraw_resignation()` | Resignation | self or `resignation.withdraw_any` |
| `listSalarySlips`, `saveSalarySlip` | Salary slips | `salary_slip.view` / `salary_slip.generate` (or self) |
| `queueOrSendSalarySlipEmail` | Salary slips / Email | `salary_slip.email` |
| `listEmailJobs`, `getEmailJob` | Email | `email.view` |
| `saveEmailJob`, `updateEmailJob` | Email | `email.retry` |
| `listAuditLogs` | Audit | `audit.view` |
| `insertAuditLog` | Audit | authenticated (system logging) |
| `listTerms`, `getTerm` | Terms | `terms.view` (or self) |
| `saveTerm`, `updateTerm` | Terms | `terms.manage` |
| `listBankChangeRequests` | Bank | `staff.bank_change.review` (or self) |
| `saveBankChangeRequest` | Bank | self (`self.bank_change.request`) |
| `updateBankChangeRequest` | Bank | `staff.bank_change.review` |
| `getCompanySettings` | Settings | `settings.view` (or authenticated public read) |
| `saveCompanySettings` | Settings | `settings.manage` |
| `getPayrollRules` | Settings | `settings.view` (or authenticated read) |
| `savePayrollRules` | Settings | `settings.manage` |
| `listUserRoles` | Roles | `roles.view` |
| `upsertUserRole` | Roles | `roles.manage` |
| `deleteUserRole` | Roles | `roles.manage` |
| `getMyRole`, `my_role()` | Identity | authenticated |
| `my_permissions()` | Identity | authenticated |
| `getProfile`, `upsertProfile` | Identity | self |

---

## 5. RLS policy -> permission map (target)

| Table | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|
| `profiles` | self OR `staff.view` | self | self OR `staff.edit` | none |
| `staff` | `staff.view` OR own email | `staff.create` | `staff.edit` | `staff.deactivate` (soft delete preferred) |
| `salary_history` | `staff.salary_history.view` OR self | `staff.salary_history.manage` | `staff.salary_history.manage` | `staff.salary_history.manage` |
| `payroll_periods` | authenticated (metadata) OR `payroll.view` | `payroll.period.create` | `payroll.attendance.edit` OR `payroll.finalize` | `payroll.period.create` |
| `payroll_records` | `payroll.view` OR own | `payroll.records.save` | `payroll.records.save` | `payroll.records.save` |
| `salary_slips` | `salary_slip.view` OR own | `salary_slip.generate` | `salary_slip.generate` | `salary_slip.generate` |
| `bank_change_requests` | `staff.bank_change.review` OR requester | self | `staff.bank_change.review` | `roles.manage` (or `settings.manage`) |
| `email_jobs` | `email.view` | `salary_slip.email` / `email.retry` | `email.retry` | `email.retry` |
| `audit_logs` | `audit.view` | authenticated (append) | none | none |
| `terms_versions` | authenticated | `terms.manage` | `terms.manage` | `terms.manage` |
| `company_settings` | authenticated | `settings.manage` | `settings.manage` | `settings.manage` |
| `payroll_rule_versions` | authenticated | `settings.manage` | `settings.manage` | `settings.manage` |
| `payroll_rate_history` | `payroll.rate_history.view` | `payroll.rate_history.manage` | none | none |
| `user_roles` | `roles.view` | `roles.manage` | `roles.manage` | `roles.manage` |
| `roles` | `roles.view` | `roles.manage` | `roles.manage` | `roles.manage` |
| `permissions` | authenticated | `roles.manage` (seed via migration) | `roles.manage` | `roles.manage` |
| `role_permissions` | `roles.view` | `roles.manage` | `roles.manage` | `roles.manage` |
| `resignation_requests` | `resignation.view` OR own | RPC only | RPC only | RPC only |
| `leave_requests` | `leave.view` OR own | RPC only | RPC only | RPC only |
| `staff_private` | service role only | service role only | service role only | service role only |

Open item: decide whether `company_settings` and `payroll_rule_versions` stay readable by all authenticated users (current behavior; needed by staff leave rules) or move to `settings.view`. Recommended: keep a public subset readable and gate the rest.

---

## 6. Current access vs target (gap list)

| # | Current | Target |
|---|---|---|
| 1 | HR can open Audit Logs and Company Settings (sidebar badge only) | Route guard requires `audit.view` / `settings.view`; sidebar filters by permission |
| 2 | HR can reveal bank details (simulated) and export payout | Requires `staff.bank_details.reveal` / `reports.export_bank_payout`, default off |
| 3 | HR can add/edit/deactivate/rejoin staff and revise salary under `is_management()` | Granular `staff.*` permissions with HR defaults |
| 4 | HR can review leave and HR-stage resignation | Explicit `leave.review`, `resignation.review_hr` |
| 5 | CEO-stage resignation is `is_super_admin()` | `resignation.review_ceo` (non-delegable) |
| 6 | Payroll reopen is `is_super_admin()` + UI guard | `payroll.reopen` (non-delegable) |
| 7 | Terms/settings/rules/user_roles writes are `is_super_admin()` | `terms.manage`, `settings.manage`, `roles.manage` |
| 8 | No effective-permission view | `my_permissions()` + Roles UI preview |

---

## 7. Sensitive and non-delegable summary

Sensitive (audited, default off for HR unless explicitly granted):

- `staff.bank_details.reveal`
- `reports.export_bank_payout`
- `audit.view`, `audit.export`
- `settings.manage`, `settings.logo.manage`
- `terms.manage`
- `payroll.rate_history.manage`
- `resignation.withdraw_any`

Non-delegable (Super Admin only, cannot be granted to HR or custom roles):

- `roles.manage`
- `roles.assign_super_admin`
- `payroll.reopen`
- `resignation.review_ceo`

Protected accounts:

- `ceo@topclues.in`
- `dbagada910@gmail.com`

Both are seeded as `SUPER_ADMIN`. The database must reject any change that would leave zero Super Admins or remove a protected account.
