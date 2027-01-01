# TODO — 2027-01-01: Staff Filtering, Payroll Excel, Bank Account, Leave Audit & Expenses Current-Month Lock

> Separate TODO file as requested — [TODO_2027-01-01.md](file:///D:/Prakash/hr-topclues/TODO_2027-01-01.md) (MCP Server Plan) was **not modified**.

---

## Executive Audit Summary (Before Coding)

I analysed the existing codebase, migrations, payroll calculations, bank storage, expense RPC, and leave engine. **Two critical decisions / conflicts must be confirmed before implementing** (#5 and #6 below), and **exact gaps were verified for all 7 requirements**.

### Decisions Required Before Implementation
- [ ] **Decision 1 — Leave Policy Conflict (#6):** The request asks for **3-day advance leave (`1 Jan – 3 Jan`) → `1 EL (Earned Leave) + 1 CL + 1 LWP`**. This **directly conflicts** with Topclues' currently live & approved policy (`HR_RULES_AND_POLICY.md`, `leaveRules.ts`, `apply_leave` RPC), where **`EL` = Emergency Leave (not Earned Leave)** and **monthly paid allowance is `1 day TOTAL` (`CL + min(EL, 1) ≤ 1`)**. Choose:
  - **Option A (Keep current approved policy):** `1 CL + 2 LWP` for advance future leaves (or `1 EL + 2 LWP` for short-notice), plus make multi-segment submission atomic in a single DB transaction.
  - **Option B (New policy — add Earned Leave / allow `1 EL + 1 CL` = 2 paid days/month):** Major policy, schema, RPC, payroll, points, and HR policy update.
- [ ] **Decision 2 — Full vs Masked Bank Account Number (#5):** `public.staff`, `public.payroll_records`, and `public.salary_slips` **only store `account_number_masked` (e.g., `XXXXXX0250`)**. Even the existing audited reveal modal (`StaffListPage.tsx:529`) only displays the masked column. Choose:
  - **Option A:** Include existing `account_number_masked` (safe, zero new plaintext risk).
  - **Option B:** Store & export **full unmasked account numbers** — requires encrypted server-side storage + CEO-only backend RPC/Edge Function + mandatory audit log (never plaintext in client-readable tables).
- [ ] **Decision 3 — Active Staff vs Exited Mid-Month (`#1–#4`):** Currently `2026-12` `payroll_periods.total_base_salary` (`₹475,000.00`) includes `Inactive` staff (`EMP-025 Saroj masi ₹1,000` + `EMP-031 Dhwani Jain ₹15,000` = `₹16,000`). Confirm whether **historical finalized `2026-12`** totals stay untouched while **Jan 2027+ / active exports / dashboard KPIs** filter strictly to `status = 'Active'`.
- [ ] **Decision 4 — Expenses Date Lock Scope (#7):** Confirm whether the current-month restriction applies strictly to **both Staff AND HR/CEO on-behalf submissions**, or allows HR/CEO to record prior-month adjustments when needed (e.g., `31 Dec` claim submitted on `1 Jan`).

---

## Detailed Codebase & Leave Audit Findings

### 1. Leave Audit (#6 — Critical Findings)
**Files audited:**
- [src/lib/leaveRules.ts](file:///D:/Prakash/hr-topclues/src/lib/leaveRules.ts)
- [src/components/leave/StaffApplyLeaveModal.tsx](file:///D:/Prakash/hr-topclues/src/components/leave/StaffApplyLeaveModal.tsx)
- [src/pages/staff/StaffLeavePage.tsx](file:///D:/Prakash/hr-topclues/src/pages/staff/StaffLeavePage.tsx)
- [HR_RULES_AND_POLICY.md](file:///D:/Prakash/hr-topclues/HR_RULES_AND_POLICY.md)
- Latest DB RPC: [20261222161500_limit_hourly_leave_4_per_month.sql](file:///D:/Prakash/hr-topclues/supabase/migrations/20261222161500_limit_hourly_leave_4_per_month.sql) (`public.apply_leave`)
- Cancellation / Edit RPCs: [20261224100000_leave_edit_and_cancellations.sql](file:///D:/Prakash/hr-topclues/supabase/migrations/20261224100000_leave_edit_and_cancellations.sql)

**What the system ACTUALLY does today:**
1. **Terminology mismatch:** `EL` = **Emergency Leave**, NOT *Earned Leave*. There is **no separate Earned Leave accrual/balance table** in the schema.
2. **Monthly paid cap = 1 day TOTAL:**
   - `DEFAULT_CL_ALLOWANCE = 1`, `DEFAULT_EL_ALLOWANCE = 1`.
   - Rule enforced in BOTH frontend (`leaveRules.ts`) and backend (`apply_leave`):
     `clDays + Math.min(elDays, elAllowed) <= clAllowed (= 1)`.
   - `1 CL + 1 EL` in the same month is **explicitly rejected** by both frontend validation and Postgres RPC.
3. **Advance 3-day leave behavior (`1 Jan – 3 Jan`):**
   - If applied **in advance (before 7 PM Dec 31)**: `planLeaveSegments()` splits it into **`1 CL (1 Jan) + 2 LWP (2–3 Jan)`** — NOT `1 EL + 1 CL + 1 LWP`.
   - If applied **on `1 Jan` (same-day / short-notice)**: `isNextDayAfterCutoff('2027-01-01')` is `true`, so `planLeaveSegments()` splits it into **`1 EL (1 Jan) + 2 LWP (2–3 Jan)`**.
4. **Non-atomic multi-segment submission bug (Real Bug Found!):**
   - In [StaffApplyLeaveModal.tsx](file:///D:/Prakash/hr-topclues/src/components/leave/StaffApplyLeaveModal.tsx#L123-L148), each auto-split segment calls `await applyLeave(...)` **sequentially in a JS `for` loop** (not one DB transaction).
   - If segment 1 succeeds and segment 2 fails (network error / overlap / cutoff tick across 7 PM), the database is left with a **partial leave submission**.
   - **Fix needed:** Wrap multi-segment submission in a single transactional Postgres RPC (all segments succeed or all roll back).
5. **Double-deduction & consistency check:**
   - `summarizeLeaveBalance()` counts `PENDING`, `HR_APPROVED`, and `APPROVED` requests dynamically from `leave_requests` (no mutable counter column to double-decrement).
   - However, during the Dec 2026 audit we noticed **manual payroll edits** can drift from approved `leave_requests` (17 staff had `LEAVE DIFF` between approved leaves and `payroll_records` fields — mostly manual adjustments / historical CSV sync). Auto-sync on approval should be verified end-to-end with a controlled test employee.
6. **Note on `excessELMultiplier`:** `payrollCalculator.ts` uses **`1.5×`** per-day salary for excess EL, while `HR_RULES_AND_POLICY.md` mentions Policy v1.1 text says **`2×`**.
7. **Controlled test environment note:** Do NOT run the `1 Jan – 3 Jan` leave test on a real employee in production — use a dedicated test staff account (or local/branch DB) and verify zero side effects on real payroll/points.

---

### 2. Gap Analysis Across All 7 Requirements

| # | Requirement | Current State | Exact Files / Lines | Gap |
|---|---|---|---|---|
| **1** | Monthly Excel – Active Employees Only | `ReportsPage.tsx` `handleExportBankSalaryExcel()` filters `status === 'Active'` **client-side only** and **falls back to `staffList` (all staff)** if 0 active. `handleExportStandardCSV()` & `PayrollEntryPage.tsx` `handleDownloadPayrollCSV()` export **all** `records` including inactive/left. | [ReportsPage.tsx](file:///D:/Prakash/hr-topclues/src/pages/admin/ReportsPage.tsx#L89-L194), [PayrollEntryPage.tsx](file:///D:/Prakash/hr-topclues/src/pages/admin/PayrollEntryPage.tsx#L672-L686) | Missing backend/RPC active-only filter + remove `activeStaff.length > 0 ? activeStaff : staffList` fallback + filter standard/payroll exports to Active. |
| **2** | Total Base Salary – Active Only | `DashboardPage.tsx`, `ReportsPage.tsx`, and `PayrollEntryPage.tsx` sum `monthlySalary` across **ALL** `payroll_records` (including `Inactive`/`Left` rows kept via `leavingDate >= pId` or existing records). In `2026-12`, `₹475,000` includes `₹16,000` of inactive staff (`EMP-025`, `EMP-031`). | [DashboardPage.tsx](file:///D:/Prakash/hr-topclues/src/pages/admin/DashboardPage.tsx#L114), [PayrollEntryPage.tsx](file:///D:/Prakash/hr-topclues/src/pages/admin/PayrollEntryPage.tsx#L169-L175), [PayrollEntryPage.tsx](file:///D:/Prakash/hr-topclues/src/pages/admin/PayrollEntryPage.tsx#L515), [ReportsPage.tsx](file:///D:/Prakash/hr-topclues/src/pages/admin/ReportsPage.tsx) | Inconsistent with Active-only totals; need unified active-only aggregation and deduplication by `staff_id`. |
| **3** | Super Admin Portal – Default Active Employees | `StaffListPage.tsx` already defaults `directoryView` to `'current'` and has an `'old'` tab (`Old Staffs`). | [StaffListPage.tsx](file:///D:/Prakash/hr-topclues/src/pages/admin/StaffListPage.tsx#L148), [StaffListPage.tsx](file:///D:/Prakash/hr-topclues/src/pages/admin/StaffListPage.tsx#L1081-L1088) | Audit all KPI cards, counts, and salary stats in `StaffListPage` & `DashboardPage` so default figures count `Active` only while keeping `Old Staffs` history accessible. |
| **4** | Salary Slips Active-Only + Payroll **Old Staff** Tab | `SalarySlipsPage.tsx` already has `All / Active / Inactive & Left` tabs, **but defaults to `'ALL'`** and includes inactive staff in batch actions. `PayrollEntryPage.tsx` `handleBatchGenerateSlips()` generates slips for **all** `recordsToSave` (including inactive/left). **No `Old Staff` tab exists inside Payroll.** | [SalarySlipsPage.tsx](file:///D:/Prakash/hr-topclues/src/pages/admin/SalarySlipsPage.tsx#L319-L350), [PayrollEntryPage.tsx](file:///D:/Prakash/hr-topclues/src/pages/admin/PayrollEntryPage.tsx#L689-L725) | Default slips view to Active, block inactive/old staff from regular monthly slip generation (preserve historical slips), and add dedicated **Old Staff** tab in Payroll. |
| **5** | Bank Account Number in Excel | `ReportsPage.tsx` Bank Salary `.xlsx` already has `'A/C Number'` column filled with **`accountNumberMasked`** only. `PayrollEntryPage.tsx` exports **CSV** (no bank column). **Full unmasked account numbers are NOT stored in `staff` / `payroll_records` / `salary_slips`** (only `account_number_masked`; `bank_change_requests` / `encrypted_payload` checked). | [init_schema.sql](file:///D:/Prakash/hr-topclues/supabase/migrations/20261102162000_init_schema.sql#L93-L96), [StaffListPage.tsx](file:///D:/Prakash/hr-topclues/src/pages/admin/StaffListPage.tsx#L509-L532), [ReportsPage.tsx](file:///D:/Prakash/hr-topclues/src/pages/admin/ReportsPage.tsx#L134-L160) | Critical data/security decision: masked vs full encrypted account number + CEO-only audited server-side export RPC. |
| **6** | Advance Leave Test (`1–3 Jan` → `1 EL + 1 CL + 1 LWP`) | Policy conflict + non-atomic multi-segment submit loop (detailed above). | [leaveRules.ts](file:///D:/Prakash/hr-topclues/src/lib/leaveRules.ts), [StaffApplyLeaveModal.tsx](file:///D:/Prakash/hr-topclues/src/components/leave/StaffApplyLeaveModal.tsx#L123-L148), [20261222161500_limit_hourly_leave_4_per_month.sql](file:///D:/Prakash/hr-topclues/supabase/migrations/20261222161500_limit_hourly_leave_4_per_month.sql) | Requires Decision 1 before coding; fix atomic multi-segment DB transaction regardless of policy option. |
| **7** | Expenses – Current Month Date Selection | `StaffExpenseClaimsPage.tsx` `<input type="date">` has **no `min`/`max`** and uses UTC `toISOString()` instead of IST. `ExpenseClaimsPage.tsx` (HR/CEO) needs same check. Backend RPC `submit_expense_claim` has **zero date range validation** (directly caused `2026-11-30` claims like Bhargav's missing `₹548`!). | [StaffExpenseClaimsPage.tsx](file:///D:/Prakash/hr-topclues/src/pages/staff/StaffExpenseClaimsPage.tsx#L63), [StaffExpenseClaimsPage.tsx](file:///D:/Prakash/hr-topclues/src/pages/staff/StaffExpenseClaimsPage.tsx#L477-L485), [ExpenseClaimsPage.tsx](file:///D:/Prakash/hr-topclues/src/pages/admin/ExpenseClaimsPage.tsx#L68-L70), [20261225144500_holiday_day_and_hours_claims.sql](file:///D:/Prakash/hr-topclues/supabase/migrations/20261225144500_holiday_day_and_hours_claims.sql#L22-L106) | Add IST current-month `min`/`max` + frontend validation + backend validation inside `submit_expense_claim` (and `update_expense_claim`!). |

---

## Implementation Checklist (After Decisions Are Confirmed)

### Phase 1 — Backend / Supabase Validations & Queries (`supabase/migrations/`)
- [x] **Expenses Current-Month Validation (#7):**
  - [x] Update `public.submit_expense_claim` and `public.update_expense_claim` to enforce `expense_date` between 1st and last day of current `Asia/Kolkata` month (automatically rolls over on the 1st of every new month).
  - [x] Preserve all existing/historical `expense_claims` untouched.
  - [x] Enforced for both Staff and HR/CEO submissions via `assert_expense_date_in_current_month()`.
- [x] **Active-Only Export & Summary RPC (#1, #2, #5):**
  - [x] Create read-only RPC `get_active_payroll_export(p_period_id text)` (role-restricted: `SUPER_ADMIN` for bank account column) that filters `s.status = 'Active'` at the SQL level, deduplicates by `staff_id`, and returns exact counts & totals matching the filtered list.
  - [x] Audit `persistPayrollDraft()` / totals helper so active-only totals match across Dashboard, Reports, Payroll, and Excel.
  - [x] Uses masked bank account number (`account_number_masked`) safely restricted to `SUPER_ADMIN` server-side.
- [x] **Atomic Multi-Segment Leave RPC & Independent CL/EL Quotas (#6):**
  - [x] Added transactional `apply_leave_segments()` RPC so split leaves succeed/roll back atomically.
  - [x] Updated `apply_leave`, `update_leave_record`, `leaveRules.ts`, `payrollCalculator.ts`, `StaffLeavePage.tsx`, `LeaveRequestsPage.tsx`, and `StaffApplyLeaveModal.tsx` so `CL` (1/month) and `EL` (1/month) are tracked independently (`1–3 Jan` same-day morning → `1 EL + 1 CL + 1 LWP`; `5–6 Jan` advance → `1 CL + 1 LWP`).

### Phase 2 — Active-Only Filtering, Totals & Excel Export (#1, #2, #3, #5)
- [x] **[ReportsPage.tsx](file:///D:/Prakash/hr-topclues/src/pages/admin/ReportsPage.tsx):**
  - [x] Remove the `activeStaff.length > 0 ? activeStaff : staffList` fallback in `handleExportBankSalaryExcel()`.
  - [x] Switch Bank Salary Excel export to use the backend active-only query/RPC and verify exact column mapping & access restriction (`SUPER_ADMIN` only + audit log).
  - [x] Filter standard CSV exports & displayed summary totals to **Active** employees for current payroll generation (keep historical toggle for old records).
- [x] **[PayrollEntryPage.tsx](file:///D:/Prakash/hr-topclues/src/pages/admin/PayrollEntryPage.tsx):**
  - [x] Exclude `Inactive`/`Left`/old staff from **current monthly active** calculations, base salary sum, employee counts, batch slip generation, and monthly Excel/CSV export.
  - [x] Add **Bank Account Number** column (masked, `SUPER_ADMIN` only) as a separate column in the monthly Excel export without breaking existing columns/format.
  - [x] Ensure employee counts, Total Base Salary, Additions, Deductions, and Net Payout stay consistent with Dashboard & Reports.
- [x] **[DashboardPage.tsx](file:///D:/Prakash/hr-topclues/src/pages/admin/DashboardPage.tsx) & [StaffListPage.tsx](file:///D:/Prakash/hr-topclues/src/pages/admin/StaffListPage.tsx):**
  - [x] Ensure `Total Base Salary` and all default KPI cards/summaries count **Active Employees only** (no double-counting).
  - [x] Verify default listing in Super Admin Portal displays Active Employees only while retaining access to historical/old staff records.

### Phase 3 — Salary Slips Active-Only & Payroll **Old Staff** Tab (#4)
- [x] **[SalarySlipsPage.tsx](file:///D:/Prakash/hr-topclues/src/pages/admin/SalarySlipsPage.tsx):**
  - [x] Default tab to **`ACTIVE`** (instead of `'ALL'`).
  - [x] Ensure regular monthly slip generation (`handleBatchGenerateSlips` / bulk actions) includes **Active** employees only.
  - [x] Preserve all previously generated historical slips for inactive/exited staff.
- [x] **Old Staff Tab inside Payroll ([PayrollEntryPage.tsx](file:///D:/Prakash/hr-topclues/src/pages/admin/PayrollEntryPage.tsx)):**
  - [x] Add a tab switcher matching [StaffListPage.tsx](file:///D:/Prakash/hr-topclues/src/pages/admin/StaffListPage.tsx): **`Active Payroll`** | **`Old Staff`**.
  - [x] In **`Old Staff`**, list all non-Active staff (`Inactive` / `Left` / resigned / terminated) with their historical payroll records & previously generated salary slips (read-only view for HR/CEO).
  - [x] Guarantee Old Staff are excluded from current monthly payroll totals, recalculations, and slip generation.

### Phase 4 — Expenses Current-Month Date Lock (#7)
- [x] Add small IST helper (reusing `getLocalDateAndTime(..., 'Asia/Kolkata')`) returning `{ firstDate, lastDate, today }` for the current month (auto-updates at month rollover).
- [x] **[StaffExpenseClaimsPage.tsx](file:///D:/Prakash/hr-topclues/src/pages/staff/StaffExpenseClaimsPage.tsx):**
  - [x] Replace UTC `new Date().toISOString().slice(0, 10)` with IST today.
  - [x] Set `min={firstDate}` and `max={lastDate}` on `<input type="date">` and validate on submit (both New & Edit modals).
  - [x] Show clear helper text (e.g., *"Allowed dates: 01 Jan 2027 – 31 Jan 2027"*).
- [x] **[ExpenseClaimsPage.tsx](file:///D:/Prakash/hr-topclues/src/pages/admin/ExpenseClaimsPage.tsx):**
  - [x] Apply matching date restriction.

### Phase 5 — Controlled Leave Testing & Final QA (#6 & #8)
- [ ] Use a **controlled test employee** (never real staff balances/payroll) to test `1 Jan – 3 Jan` advance leave:
  - [ ] Verify auto-split matches confirmed policy (Decision 1).
  - [ ] Verify clear UI display of each leave type & day count before and after submit.
  - [ ] Verify atomic submission (no partial segment writes on failure).
  - [ ] Verify two-step `HR → CEO` approval workflow updates balances exactly once (no double deduction).
  - [ ] Verify LWP propagates cleanly to attendance & payroll calculations and stays consistent across Staff Leave History, Admin Portal, Attendance, and Payroll.
  - [ ] Clean up or revert test employee records after QA.
- [ ] Verify full checklist:
  - [ ] Monthly Excel contains only Active Employees.
  - [ ] Total Base Salary includes only Active Employees (identical on Dashboard, Reports, Payroll, Excel).
  - [ ] Super Admin Portal displays only Active Employees in default listing.
  - [ ] Salary slips generate only for Active Employees.
  - [ ] Old Staff tab works inside Payroll and preserves historical records/slips.
  - [ ] Bank Account Number column appears accurately with proper access restriction & audit log.
  - [ ] Advance leave allocation, approval, balances, attendance, and payroll match with zero duplicate deductions.
  - [ ] Expenses date picker & backend RPC block previous/future-month dates (existing records unchanged).
  - [ ] `npm run lint`, `npm test`, and `npm run build` all pass.
