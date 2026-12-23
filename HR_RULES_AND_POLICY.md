# Topclues Solutions — Complete HR, Leave, Attendance, Payroll & Points Rules

> **Purpose:** Complete end-to-end reference of all active HR, Leave, Attendance, Payroll, Claims, and Performance Point rules implemented in the system, plus an **HR Confirmation Checklist** at the end for HR sign-off.

---

## 1. Compensation, Salary & Payroll Cycle
- **Disbursement Schedule:** Monthly salaries are disbursed on or before the **5th** of the succeeding calendar month via NEFT/IMPS/RTGS.
- **Financial Year & Currency:** 1st April to 31st March; all amounts in INR (₹).
- **Per-Day Salary Formula:**
  $$\text{Per-Day Salary} = \frac{\text{Monthly Salary}}{\text{Total Days in Month (28, 29, 30, or 31)}}$$
  - *Example:* ₹15,000 in a 30-day month = **₹500/day**.
- **Mid-Month Salary Revisions:** Day-weighted proration across salary segments within the month.
- **Rounding:** All currency amounts are rounded half-up to 2 decimal places (paise precision).
- **Discrepancy Reporting:** Employees must report any payroll/leave calculation discrepancy to HR within **7 days** of salary slip publication.

---

## 2. Leave Policy (CL, EL, LWP & Hourly Leave)

### 2.1 Monthly Paid Leave Allowance
- **Casual Leave (CL):** **1 day per month** (`clAllowedPerMonth = 1`).
- **Emergency Leave (EL) within CL:** **1 day per month** (`elAllowedWithinCL = 1`), shared with the monthly CL slot.
- **Combined CL + EL Rule:**  
  `CL + min(EL, 1)` cannot exceed **1 day per month**.
  - `1 CL + 0 EL` → Allowed (0 deduction).
  - `0 CL + 1 EL` → Allowed (0 deduction, uses the monthly CL slot).
  - `1 CL + 1 EL` → **Not allowed** as paid EL; once the 1-day monthly CL/EL slot is used, any additional leave must be **LWP**.
  - **Excess EL Penalty:** Any EL beyond `elAllowedWithinCL` (if ever recorded in payroll) is deducted at **1.5× per-day salary** (`excessELMultiplier = 1.5` in `payrollCalculator.ts`; note Policy v1.1 text mentions 2×).

### 2.2 Leave Classification & Cutoffs (`Asia/Kolkata`)
- **7:00 PM Cutoff Rule (`19:00` IST):**
  - **Same-day leave** or **next-day leave applied at or after 7:00 PM** is classified as **short-notice**.
  - **Full-Day Short-Notice:** Cannot be applied as CL. Uses **EL** if the monthly CL/EL slot is available; otherwise automatically classified as **LWP**.
  - **First-Half Short-Notice:** Treated as **1.0 full day** (classified as **EL** if slot available, otherwise **Full-Day LWP — 1.0 day**).
  - **Second-Half Leave:** Always **0.5 day** (uses **CL** if 0.5+ day balance remains; otherwise **0.5 day LWP**).
- **Normal Future-Date Leave (before 7:00 PM previous day):**
  - **Full Day:** `endDate - startDate + 1` days. Uses CL if remaining CL ≥ requested days; otherwise **LWP**.
  - **Half Day (First Half / Second Half):** **0.5 day**, single date only. Uses CL if remaining CL ≥ 0.5; otherwise **LWP**.
- **LWP Deduction:** Deducted at **1× per-day salary** per LWP day.

### 2.3 Hourly Leave
- **Duration Limits:** Minimum **0.5 hours (30 minutes)**, maximum **4.0 hours** per request, single date only.
- **Monthly Cap:** Maximum **4 hourly leaves per month** (counting `PENDING`, `HR_APPROVED`, and `APPROVED`).
- **Payroll Impact:** Classified as `LWP` (`0` leave days) and synced to **`early_leave_hours`** on final approval, deducted at **₹50/hour** (`earlyLeaveRatePerHour = 50`).

### 2.4 General Leave Rules & Approval Workflow
- **Same-Month Rule:** Start date and end date must be within the **same calendar month**.
- **No Overlaps:** Cannot overlap with any existing `PENDING`, `HR_APPROVED`, or `APPROVED` leave request.
- **Past Dates:** Employees cannot apply for past leave dates (only HR/Super Admin can apply on behalf).
- **Two-Step Approval:**
  1. **Step 1 — HR** (`PENDING` → `HR_APPROVED` or `REJECTED`)
  2. **Step 2 — CEO / Super Admin** (`HR_APPROVED` → `APPROVED` or `REJECTED`)
  - Reviewers cannot review their own leave requests. Rejection requires a mandatory note.

---

## 3. Attendance, Late Arrivals, Breaks & Early Departures
- **Daily Entry Grace:** **10 minutes** after assigned shift start time (`lateGraceMinutes = 10`).
  - *Example (9:00 AM shift):* Arriving up to 9:10 AM is on time; 9:11 AM or later counts as 1 late arrival.
- **Monthly Free Late Grace:** **2 late arrivals per month** are forgiven (`lateAllowedGrace = 2`).
- **Late Penalty:** For every **2 complete late arrivals** beyond the 2 free lates (`latesPerDeductionBlock = 2`), **0.5 day** of per-day salary is deducted (`latePenaltyDaysPerPair = 0.5`).
  - 0–2 lates → 0 days deducted
  - 3 lates → 0 days deducted (only 1 chargeable late, incomplete pair)
  - 4–5 lates → 0.5 day deducted
  - 6–7 lates → 1.0 day deducted
- **Extra Break Deduction:** Unapproved break hours beyond standard break are deducted at **₹50/hour** (`extraBreakRatePerHour = 50`).
- **Early Departure Deduction:** Early departure hours (including approved Hourly Leaves) are deducted at **₹50/hour** (`earlyLeaveRatePerHour = 50`).

---

## 4. Overtime, Holiday Duty, Outstation & Expense Claims

### 4.1 Additions & Allowances
- **Overtime / Extra Hours (Working Days):** **₹100/hour** (`extraHoursRatePerHour = 100`).
  - *Extra Hours Claim Rule:* Minimum **30 minutes (0.5 hour)** required to submit an `EXTRA_HOURS` claim.
- **Full-Day Holiday / Weekly-Off Duty:** **1.5× per-day salary** (`holidayWorkingDayMultiplier = 1.5`).
- **Partial Holiday Hours:** **₹150/hour** (`holidayHourlyRate = 150`).
- **Outstation Duty (Full Day Allowance):** **₹250/day** (`outdoorWorkRatePerDay = 250`).
- **Outstation Night Stay Allowance:** **₹500/night** (`outstationNightStayRate = 500`).

### 4.2 Expense & Incentive Claims
- **Supported Claim Types:** `PETROL_FUEL`, `FOOD`, `TELECALLER_INCENTIVE`, `OUTDOOR_DAY`, `OUTDOOR_NIGHT_STAY`, `EXTRA_HOURS`, `OTHER_EXPENSE`.
- **Two-Step Approval:** HR first (`PENDING` → `HR_APPROVED`), then CEO/Super Admin final approval (`HR_APPROVED` → `APPROVED`).
- **Payroll Sync:** Approved claims are added to the monthly payout (`OUTDOOR_DAY`, `OUTDOOR_NIGHT_STAY`, and `EXTRA_HOURS` sync directly to payroll fields on final approval).

---

## 5. Performance Point System
When enabled (`pointSystemEnabled = true`):

### Positive Points
- **On-Time Working Day ("Without Late"):** **+0.25 points** per on-time working day.
- **Overtime / Extra Hours:** **+1.0 point** per hour.
- **Outdoor / Outstation Duty:** **+1.5 points** per day.
- **Holiday Duty:** **+2.0 points** per day.

### Negative Points (Deductions)
- **Casual Leave (CL):** **0 points** (neutral — neither positive nor negative).
- **Emergency Leave (EL) & LWP:** **-1.0 point** per day.
- **Chargeable Late Days:** **-0.5 points** per chargeable late day.
- **Early Leave Hours:** **-0.5 points** per hour.
- **Extra Break Hours:** **-0.5 points** per hour.

---

## 6. Workplace Discipline & Privacy (Policy v1.1)
1. **Personal Safety & Accidents:** Employees are responsible for personal safety inside/outside office and must follow traffic/safety rules during fieldwork.
2. **Personal Belongings:** Company is not responsible for loss, theft, or damage of personal valuables.
3. **Personal Disputes:** Personal quarrels/disputes are the responsibility of involved individuals.
4. **Company Assets:** Employees are accountable for damage, loss, or misuse of company laptops, phones, chargers, hard disks, etc.
5. **Data Security:** Strict confidentiality of company and client data; unauthorized sharing or leakage is subject to disciplinary action.
6. **Mobile & Chatting:** Personal chatting, non-work WhatsApp groups, and entertainment during working hours are prohibited.
7. **Respect & Conduct:** Respect toward reporting authority, seniors, colleagues, and management is mandatory; serious misconduct may lead to termination.

---

## 7. HR Confirmation Checklist (Ready to Send to HR)

> **Message / Email Template for HR Confirmation:**
>
> Hi HR Team,  
> Please review and confirm the following active HR & Payroll rules configured in the HR portal so we can keep the system 100% aligned with company policy:
>
> 1. **Monthly Paid Leave:** Is the monthly allowance **1 day total** (either `1 CL` or `1 EL`, so `1 CL + 1 EL` in the same month is not allowed and extra leave becomes **LWP**)?
> 2. **Excess EL Multiplier:** In policy text it states `2×` per-day salary for excess EL, while the payroll calculator currently uses **`1.5×`**. Which rate should be enforced (`1.5×` or `2×`)?
> 3. **Short-Notice 7:00 PM Cutoff:** Confirm that same-day / post-7:00 PM next-day requests use **EL** (if monthly slot is free) or **LWP** (if slot is used), and **First-Half** short-notice counts as **1.0 full day**.
> 4. **Hourly Leave:** Confirm **0.5 hr (30 min) to 4.0 hrs** per request, max **4 requests/month**, deducted at **₹50/hr** as early leave.
> 5. **Late Arrival Grace & Penalty:** Confirm **10-min daily grace**, **2 free lates/month**, and **0.5 day salary deduction per 2 lates** beyond the 2 free lates.
> 6. **Overtime, Holiday & Outstation Rates:** Confirm **₹100/hr** overtime (min 30 min), **1.5×/day** full holiday, **₹150/hr** partial holiday, **₹250/day** outstation, **₹500/night** night stay, and **₹50/hr** extra break / early leave.
> 7. **Points System:** Confirm **CL = 0 points (neutral)**, **+0.25/day** without late, **+1/hr** overtime, **+1.5/day** outdoor, **+2/day** holiday, and **-1/day** for EL/LWP.
>
> Please reply with **"Confirmed"** or note any corrections.
