-- Publish Terms & Conditions v1.1 adding Safety, Responsibility & Workplace Discipline
-- Generated: 2026-12-09

update public.terms_versions
set status = 'Archived'
where id = 'terms-v1.0';

insert into public.terms_versions (
  id,
  version_number,
  title,
  content,
  effective_date,
  status,
  created_by,
  created_at,
  published_by,
  published_at,
  content_hash
)
values (
  'terms-v1.1',
  '1.1',
  'Topclues Solutions Employment, Remuneration & Workplace Discipline Policy',
  $terms$TOPCLUES SOLUTIONS – PAYROLL, REMUNERATION & WORKPLACE DISCIPLINE POLICY (v1.1)

1. COMPENSATION & PAYOUT CYCLE
1.1 Monthly salaries are disbursed on or before the 5th of each succeeding calendar month via NEFT/IMPS/RTGS.
1.2 The financial year runs from 1st April to 31st March. All amounts are in INR (₹).
1.3 Per-day salary is calculated dynamically as: Monthly Salary ÷ Total Days in that Month (28, 29, 30, or 31).
    • Example: If Monthly Salary is ₹15,000 in a 30-day month → Per-day = ₹500.

2. LEAVE POLICY (CL, EL & LWP)
2.1 Casual Leave (CL): 1 paid CL is allowed per month.
    • Normal future-date leave requests use your monthly CL first; once CL is used, additional future-date leaves become LWP (1× per-day deduction per day).
2.2 Emergency Leave (EL): Same-day leave requests or requests submitted after 7:00 PM for the next day are classified as EL.
    • First EL in a month: covered under your 1 monthly CL (if CL is unused, ₹0 deduction).
    • Additional ELs (beyond the 1st EL): deducted at 2× per-day salary per day (double deduction).
    • Example (₹500/day): 1st EL (if CL unused) = ₹0; 2nd EL = 2 × ₹500 = ₹1,000 deduction.
2.3 Leave Without Pay (LWP): Unpaid leave deducted at 1× per-day salary per day.

3. ATTENDANCE & LATE ARRIVAL GRACE
3.1 Daily Entry Grace: Every employee gets a 10-minute grace window after their assigned shift start time (e.g. for a 9:00 AM shift, arriving up to 9:10 AM is on time).
3.2 Monthly Late Grace: Arriving more than 10 minutes late (e.g., 9:11 AM or later) counts as 1 late arrival. Two (2) such late arrivals are allowed free per month.
3.3 Late Penalty: For every 2 late arrivals beyond the 2 free monthly lates, 0.5 day's per-day salary is deducted.
    • Example (9:00 AM shift, ₹500/day):
      – Arriving at 9:08 AM → within 10-minute grace (not counted as late).
      – 2 lates (after 9:10 AM) in a month → ₹0 deduction (covered by monthly grace).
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
7.2 Any discrepancy in payroll or leave calculations must be reported to HR within 7 days of salary slip publication.

---

EMPLOYEE TERMS & CONDITIONS – SAFETY, RESPONSIBILITY & WORKPLACE DISCIPLINE

1. Personal Safety & Accidents
• Employees are responsible for their personal safety inside and outside the office premises.
• During fieldwork, travelling or official visits, employees must take proper care of their own safety.
• In case of any accident, injury or physical harm, inside or outside the office, the company shall not be held responsible for personal negligence or incidents beyond its legal responsibility.
• Employees must follow all safety instructions and traffic rules during fieldwork.

2. Personal Belongings
• Employees are fully responsible for their personal belongings, including mobile phones, wallets, bags and other valuables.
• The company will not be responsible for any loss, theft, damage or misplacement of personal belongings.

3. Personal Quarrels and Disputes
• Any personal arguments, fights or quarrels inside the office building or outside on the road are the responsibility of the individuals involved.
• The company will not be responsible for personal disputes unrelated to official work.
• Employees must maintain discipline and respectful behaviour at all times.

4. Company Assets and Equipment
• Every employee is personally responsible for the company assets provided to or used by them.
• Any damage, loss, theft, misuse or misplacement of company assets due to employee negligence or misconduct will be the employee's responsibility.
• Employees must take proper care of laptops, mobiles, chargers, hard disks and all other company equipment.
• Any financial recovery will be subject to applicable company policy and law.

5. Data Security and Confidentiality
• Employees are responsible for maintaining the safety and confidentiality of company and client data.
• Any suspicious activity, data leakage, unauthorised sharing or misuse of company data will be treated seriously.
• Employees will be accountable for any data-related violation caused by their negligence or unauthorised actions.

6. Personal Chatting and Mobile Usage
• Personal chatting, unnecessary mobile usage and non-work-related group conversations during working hours are strictly prohibited.
• WhatsApp and social media platforms must be used for official client communication and company work only.
• Making jokes, unnecessary conversations or wasting working hours on personal entertainment is not permitted.

7. Behaviour and Respect Towards Management
• Every employee must respect their reporting authority, seniors, colleagues and company management.
• Misbehaviour, disrespect, inappropriate language or failure to follow management instructions will not be tolerated.
• In cases of serious misconduct, the company reserves the right to take disciplinary action, including immediate termination or relieving, as permitted by applicable law.

8. Employee Responsibility
• Every employee is expected to work with honesty, dedication, discipline and professionalism.
• Employees are responsible for their actions, negligence and misuse of company resources.
• Any violation of company rules may lead to appropriate disciplinary action.$terms$,
  '2026-12-09',
  'Published',
  'ceo@topclues.in',
  now(),
  'ceo@topclues.in',
  now(),
  'hash_v1_1_topclues_2026'
)
on conflict (id) do update set
  version_number = excluded.version_number,
  title = excluded.title,
  content = excluded.content,
  effective_date = excluded.effective_date,
  status = excluded.status,
  published_by = excluded.published_by,
  published_at = excluded.published_at,
  content_hash = excluded.content_hash;
