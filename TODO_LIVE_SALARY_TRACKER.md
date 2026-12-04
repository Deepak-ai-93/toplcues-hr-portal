# Staff Live / Approximate Salary Tracker — TODO List

**Plan Reference:** `plan.md`  
**Repository:** `D:\Prakash\hr-topclues`  
**Target Role:** `STAFF` (Self-Service Live Salary Tracking)

---

## Phase 1: Pure Calculation & Merge Logic
- [x] Create `src/lib/liveSalaryCalculator.ts`
  - [x] Merge `staffProfile.monthlySalary` + `salaryHistory` mid-month segments (`buildPeriodSalarySegments`)
  - [x] Merge `leaveRequests` (`APPROVED`, plus optional `PENDING` toggle) for `CL`, `EL`, `LWP` (including `0.5` half-day leaves)
  - [x] Merge draft/finalized `payrollRecord` attendance & extra work (`lateCount`, `extraBreakHours`, `earlyLeaveHours`, `extraHours`, `holidayWorkingDays`, `outdoorWorkingDays`, `outstationNightStayDays`, `holidayWorkingHours`)
  - [x] Sum `APPROVED` `expenseClaims` for the selected month separately (`approvedExpensesTotal`)
  - [x] Reuse `calculatePayroll()` from `src/lib/payrollCalculator.ts` for exact parity with official payroll
  - [x] Return structured `LiveSalaryEstimate` (`breakdown`, `approvedExpensesTotal`, `estimatedTotalPayout`, `status`, `leaveSummary`)

## Phase 2: API Layer
- [x] Add `getMyLiveSalaryData(staffId: string, periodId: string)` in `src/lib/api.ts`
  - [x] Fetch `payroll_period`, `payroll_record` (single staff), `leave_requests`, `expense_claims`, `salary_history`, and active `payroll_rule_versions` in parallel
  - [x] Gracefully handle months where `payroll_period` or `payroll_record` has not been created yet

## Phase 3: Frontend Components & Pages
- [x] Create `src/components/staff/LiveSalaryCard.tsx`
  - [x] Display large **Estimated Net Salary** figure + status badge (`Live Estimate` / `Draft Payroll` / `Finalized`)
  - [x] Show 4-part summary strip: Base Salary, Extra Work & Outstation (`+`), Approved Expenses/Incentives (`+`), Leave & Attendance Deductions (`-`)
  - [x] Add **Include Pending Leaves** toggle
  - [x] Add `"View Breakdown & Simulator"` action
- [x] Integrate `LiveSalaryCard` into `src/pages/staff/StaffDashboardPage.tsx`
- [x] Create `src/pages/staff/StaffLiveSalaryPage.tsx`
  - [x] Month selector (defaults to current month)
  - [x] Transparent line-by-line Earnings & Deductions breakdown table
  - [x] Interactive client-side **What-If Simulator** (Extra Leave Days, Overtime Hours, Outstation Days, Night Stay Days, Late Arrivals)
  - [x] Disclaimer banner noting live estimate vs finalized payroll
- [x] Wire `staff-live-salary` route in `src/components/layout/Sidebar.tsx` and `src/App.tsx`

## Phase 4: Testing & Verification
- [x] Create `src/lib/liveSalaryCalculator.test.ts`
  - [x] Test base salary with 0 leaves/OT
  - [x] Test 1 CL free + LWP & 0.5 half-day LWP deductions
  - [x] Test OT (`₹100/hr`), Holiday (`₹150/hr` & `1.5×`), Outstation (`₹250/day`), Night Stay (`₹500/day`), and Approved Expenses
  - [x] Test `includePendingLeaves` toggle & finalized payroll precedence
- [x] Update `package.json` `test` script to include `src/lib/liveSalaryCalculator.test.ts`
- [x] Run `npm run lint` (`tsc --noEmit`)
- [x] Run `npm test`
- [x] Run `npm run build` (`vite build`)
- [x] Commit & push to `origin/main`
