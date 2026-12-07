-- Update terms-v1.0 in public.terms_versions with clear, example-driven policy text
-- matching current leave (1 CL/month, 7 PM EL cutoff, HR->CEO 2-step), late, OT, and outstation rules.

insert into public.terms_versions (
  id, version_number, title, content, effective_date, status, created_by, published_by, published_at, content_hash
) values (
  'terms-v1.0',
  '1.0',
  'Topclues Solutions Master Employment & Salary Payout Policy',
  $policy$TOPCLUES SOLUTIONS – PAYROLL AND REMUNERATION POLICY (v1.0)

1. REMUNERATION CYCLE & FINANCIAL CALENDAR
1.1 The payroll cycle runs from the 1st of every calendar month to the last calendar day of that month (28/29/30/31 days depending on the month).
1.2 The financial year runs from 1st April to 31st March. All amounts are in INR (₹).
1.3 Per-Day Salary Formula: Monthly Base Salary ÷ Calendar Days in Month.
    • Example: If your monthly salary is ₹15,000 in a 30-day month, your per-day salary is ₹15,000 ÷ 30 = ₹500/day.

2. LEAVE POLICY: CL, EL, LWP & TWO-STEP APPROVAL
2.1 Monthly Paid Leave Quota:
    • Full-time staff receive 1 Casual Leave (CL) per calendar month.
    • Maximum 1 Emergency Leave (EL) per month is permitted within that CL quota without extra penalty.
2.2 How the Portal Auto-Classifies Your Leave:
    • Advance Leave (CL): Applying at least 1 day ahead (before 7:00 PM) when your 1 CL is unused → Casual Leave (CL) (no salary cut).
      Example: Today is 7 Dec (2:00 PM) and you apply for 9 Dec → CL (0 deduction).
    • After CL is Used (LWP): Once your 1 CL for the month is used, any normal future leave is Leave Without Pay (LWP) (1.0 day salary deduction per full day, 0.5 day for half day).
      Example: You already used 1 CL in Dec. On 7 Dec you apply for 9 Dec → LWP (deducts 1 day = ₹500 on a ₹15,000/30-day salary).
    • Same-Day or Post-7 PM Next-Day Leave (EL): Applying for today, or applying at/after 7:00 PM IST for tomorrow, is always classified as Emergency Leave (EL).
      Example: On 7 Dec at 7:30 PM you apply for 8 Dec → EL.
    • Excess EL Deduction: Any EL taken beyond the 1 permitted allowance deducts 1.5× per-day salary per extra EL.
      Example: You already used 1 CL/EL this month and take 1 extra EL → deduction = 1.5 × ₹500 = ₹750.
2.3 Half-Day Rules:
    • First Half (advance, before 7:00 PM previous day): counts as 0.5 day.
    • First Half (same morning or after 7:00 PM previous day): treated as 1.0 full-day EL.
    • Second Half: may be requested anytime and counts as 0.5 day.
2.4 Two-Step Approval Workflow:
    • Every leave request goes through Step 1: HR Review → Step 2: CEO Final Approval.
    • You receive live notifications when HR approves ("HR Approved – Awaiting CEO") and when CEO gives Final Approval ("Final Approved").

3. ATTENDANCE, GRACE TIME & LATE ARRIVALS
3.1 Monthly Grace: 2 late arrivals (within 10 minutes of shift start) are allowed free per month.
3.2 Late Penalty: For every 2 late arrivals beyond the 2 free grace lates, 0.5 day's per-day salary is deducted.
    • Example (₹500/day):
      – 2 lates in a month → ₹0 deduction (covered by grace).
      – 4 lates in a month → 2 chargeable lates → 0.5 day deducted (₹250).
      – 6 lates in a month → 4 chargeable lates → 1.0 day deducted (₹500).

4. EXTRA BREAKS & EARLY DEPARTURES
4.1 Unapproved break durations beyond standard meal/tea breaks are deducted at ₹50 per hour.
4.2 Early departures before shift end without prior approval are deducted at ₹50 per hour.
    • Example: 2 hours of early departure = 2 × ₹50 = ₹100 deduction.

5. OVERTIME, HOLIDAY DUTY & OUTSTATION ALLOWANCES
5.1 Overtime (Working Days): Approved extra hours are paid at ₹100 per hour.
    • Example: 3 extra hours = 3 × ₹100 = +₹300.
5.2 Full-Day Holiday / Weekly-Off Duty: Paid at 1.5× per-day salary.
    • Example (₹500/day): 1 full holiday worked = 1.5 × ₹500 = +₹750.
5.3 Partial Holiday Hours: Paid at ₹150 per hour.
    • Example: 4 hours on a holiday = 4 × ₹150 = +₹600.
5.4 Outstation Duty & Night Stay:
    • Outstation Full Day Allowance: ₹250 per day.
    • Outstation Night Stay Allowance: ₹500 per night.
    • Example: 2-day outstation trip with 1 night stay = (2 × ₹250) + (1 × ₹500) = +₹1,000.

6. PERFORMANCE POINT SYSTEM & EXPENSE CLAIMS
6.1 Performance Points are tracked monthly in your "My Points" tab (positive points for overtime, holiday duty, and outstation work; deductions for leaves, lates, early departures, and extra breaks).
6.2 Approved Expense & Incentive Claims (Petrol, Food, Telecaller Incentives, Other) are added to your monthly payout.

7. BANKING PRIVACY, SALARY SLIPS & DISCREPANCIES
7.1 Employee bank credentials are encrypted in secure vaults; salary slips show masked account numbers only.
7.2 Any discrepancy in payroll or leave calculations must be reported to HR within 7 days of salary slip publication.$policy$,
  '2026-04-01',
  'Published',
  'ceo@topclues.in',
  'ceo@topclues.in',
  now(),
  'hash_v1_topclues_2026_examples'
)
on conflict (id) do update set
  title = excluded.title,
  content = excluded.content,
  content_hash = excluded.content_hash;
