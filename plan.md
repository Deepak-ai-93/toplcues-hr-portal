# Staff Live / Approximate Salary Tracker — Implementation Plan

**Repository:** `D:\Prakash\hr-topclues`  
**Target Role:** `STAFF` (self-service live salary tracking) · `HR` / `SUPER_ADMIN` (source data & approvals)  
**Stack:** React 19 + TypeScript + Tailwind CSS v4 + Supabase (Postgres, RLS, RPCs)

---

## 1. Goal & User Experience

Allow every **Staff Member** to instantly track their **approximate / estimated net salary** for the current month in real time based on:
- **Base Monthly Salary** (prorated if a salary revision takes effect mid-month)
- **Leaves Taken / Pending** (`CL`, `EL`, `LWP`, including `0.5` day first-half / second-half leaves)
- **Attendance Deductions** (late arrivals beyond 2 × 10-min grace blocks, extra break hours, early leave hours)
- **Extra Work Additions** (extra hours @ ₹100/hr, holiday hours @ ₹150/hr, holiday full days @ 1.5×, outstation @ ₹250/day, outstation night stay @ ₹500/day)
- **Approved Reimbursements & Telecaller Incentives** (from `expense_claims` where `status = 'APPROVED'`)

All calculations reuse `calculatePayroll()` from `src/lib/payrollCalculator.ts` so the live estimate matches the official payroll engine.

---

## 2. Data Sources & Aggregation Logic

### 2.1 Existing Tables Used (Zero Breaking Changes)
1. `public.staff` → `monthly_salary`, `salary_effective_date`, `shift_start_time`, `shift_end_time`
2. `public.salary_history` → mid-month salary segments (`buildSalarySegments`)
3. `public.payroll_rule_versions` → active `PayrollRuleConfig` (`1 CL/month`, `1 EL`, `₹100/hr OT`, `₹250/day outstation`, `₹500/day night stay`, etc.)
4. `public.payroll_records` → HR-entered draft/calculated attendance & extra work for the period (`late_count`, `extra_break_hours`, `early_leave_hours`, `extra_hours`, `holiday_working_days`, `outdoor_working_days`, `outstation_night_stay_days`, `holiday_working_hours`, `extra_payment`)
5. `public.leave_requests` → current month's `APPROVED` (and optionally `PENDING`) `CL`, `EL`, `LWP` totals (supports `0.5` half-day leaves)
6. `public.expense_claims` → current month's `APPROVED` reimbursements & telecaller incentives

### 2.2 Live Merge Priority (`src/lib/liveSalaryCalculator.ts`)
- **Leaves (`clDays`, `elCount`, `lwpDays`):**
  - If `payroll_records` exists and is `Finalized` / `Published`, use the official `payroll_records` values.
  - Otherwise (live month in progress), compute `CL`, `EL`, `LWP` directly from `leave_requests` (`APPROVED`, plus a toggle to "Include Pending Leaves" in the estimate).
- **Attendance & Extra Work:**
  - Read from the current month's draft `payroll_records` row if HR has started entering attendance/OT; otherwise default to `0`.
- **Approved Expenses & Incentives:**
  - Sum `expense_claims` where `status = 'APPROVED'` for the selected month and display separately from base salary additions.

### 2.3 Optional Phase 2 Extension: Staff Self-Logged Extra Work
- If management wants staff to log their own overtime / outstation days before HR enters payroll:
  - Add `public.extra_work_logs` (`staff_id`, `work_date`, `work_type`, `hours_or_days`, `notes`, `status: PENDING | APPROVED | REJECTED`).
  - Approved logs automatically feed into the live salary tracker and payroll draft.

---

## 3. API & Pure Utility Layer

### 3.1 `src/lib/liveSalaryCalculator.ts`
- `computeLiveSalaryEstimate(params)`:
  - Inputs: `staffProfile`, `month` (`YYYY-MM`), `rules`, `salaryHistory`, `payrollPeriod`, `payrollRecord`, `leaveRequests`, `approvedExpenses`, `options: { includePendingLeaves: boolean }`
  - Outputs:
    - `breakdown: PayrollCalculationBreakdown` (from `calculatePayroll`)
    - `approvedExpensesTotal: number`
    - `estimatedTotalPayout: number` (`breakdown.netSalary + approvedExpensesTotal`)
    - `status: 'LIVE_ESTIMATE' | 'DRAFT_PAYROLL' | 'FINALIZED'`
    - `leaveSummary: LeaveBalance`
    - `lineItems`: structured additions & deductions for UI rendering

### 3.2 `src/lib/api.ts`
- `getMyLiveSalaryData(staffId: string, periodId: string)` — fetches `payroll_records` (single row), `leave_requests` (for month), `expense_claims` (approved for month), `salary_history`, `payroll_rule_versions`, and `payroll_periods` in parallel.

---

## 4. Frontend UI Components & Pages

### 4.1 Dashboard Widget (`src/components/staff/LiveSalaryCard.tsx`)
Embedded directly at the top of **`StaffDashboardPage.tsx`**:
- **Estimated Take-Home Card:** Large tabular figure (`₹XX,XXX.XX`) with status pill (`Live Estimate` / `Official Finalized`).
- **4-Part Formula Strip:**
  - Base Salary: `₹...`
  - Extra Work & Outstation: `+₹...`
  - Approved Expenses / Incentives: `+₹...`
  - Leave & Attendance Deductions: `-₹...`
- **Toggle:** `Include Pending Leaves` checkbox (lets staff see impact of unapproved requests immediately).
- **CTA:** `"View Full Breakdown & Simulator →"` button opening `staff-live-salary`.

### 4.2 Dedicated Tracker & Simulator Page (`src/pages/staff/StaffLiveSalaryPage.tsx`)
- **Month Selector** (current month default + past months).
- **Transparent Line-by-Line Breakdown Table:**
  - Earnings: Base Salary (with mid-month proration if applicable), Overtime Hours (`hrs × ₹100`), Holiday Hours (`hrs × ₹150`), Holiday Full Days (`days × 1.5×`), Outstation (`days × ₹250`), Night Stay (`days × ₹500`), Approved Claims (`₹...`).
  - Deductions: Excess CL, Extra EL (`1.5×`), LWP, Late Penalty (`2 lates = 0.5 day` after 2 grace), Extra Break, Early Leave.
- **Instant "What-If" Simulator:**
  - Interactive sliders/inputs (client-side only, does not save to DB) for *Additional Leave Days*, *Extra Overtime Hours*, *Outstation Days*, *Late Arrivals* so a staff member can immediately see how taking a leave or working extra hours changes their estimated take-home pay.
- **Clear Disclaimer Banner:** *"This is an approximate real-time estimate based on approved/pending records. Final payout is subject to HR payroll finalization."*

### 4.3 Navigation
- Add `Live Salary Tracker` (`staff-live-salary`) to `Sidebar.tsx` and `App.tsx` under Employee Self-Service.

---

## 5. Verification Plan

1. **Unit Tests (`src/lib/liveSalaryCalculator.test.ts`):**
   - Base salary with 0 leaves/OT → equals monthly salary.
   - 1 CL used → 0 deduction; 2nd day leave (LWP) → deducts 1 day's salary; `0.5` half-day LWP → deducts 0.5 day's salary.
   - Extra hours (4 hrs × ₹100) + Outstation (1 day × ₹250) + Night stay (1 day × ₹500) + Approved expense (₹300) → adds ₹1,450 accurately.
   - `includePendingLeaves` toggle updates estimate immediately.
2. **Checks:** `npm run lint` (`tsc --noEmit`), `npm test`, `npm run build`.
3. **Manual Check:** Verify on `http://localhost:3000/` logged in as `topcluesriddhi@gmail.com` and `zinzuvadiyap50@gmail.com`.
