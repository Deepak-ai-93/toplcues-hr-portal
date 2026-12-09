/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { CompanySettings, PayrollPeriod, PayrollRecord, StaffProfile, TermsVersion } from '../types';
import {
  getCompanySettings,
  saveCompanySettings,
  savePayrollPeriod,
  savePayrollRecords,
  savePayrollRules,
  saveStaff,
  saveTerm
} from './api';
import { calculatePayroll, DEFAULT_PAYROLL_RULES } from './payrollCalculator';

export const DEFAULT_COMPANY_SETTINGS: CompanySettings = {
  companyName: 'Topclues Solutions',
  registeredAddress: 'Level 4, Tech Park, Outer Ring Road, Bengaluru, Karnataka 560103, India',
  companyEmail: 'ceo@topclues.in',
  companyPhone: '+91 96623 11895',
  companyLogoUrl: '',
  salarySlipFooter: 'Strictly Confidential – Topclues Solutions Proprietary. For official employee record only.',
  authorizedSignatoryName: 'Arunav Kumar',
  authorizedSignatoryDesignation: 'Founder & Managing Director',
  authorizedSignatorySignatureUrl: '',
  payrollEmailSenderName: 'Topclues Solutions Payroll Operations',
  payrollEmailSenderAddress: 'payroll@topclues.in',
  defaultEmailTemplate: 'Dear {fullName},\n\nYour salary slip for {monthName} {year} has been published. Please log in to your employee portal to view your statement.\n\nWarm regards,\nTopclues Solutions HR',
  updatedBy: 'ceo@topclues.in',
  updatedAt: new Date().toISOString(),
};

export const INITIAL_TERMS_V1: TermsVersion = {
  id: 'terms-v1.0',
  versionNumber: '1.0',
  title: 'Topclues Solutions Master Employment & Salary Payout Policy',
  content: `TOPCLUES SOLUTIONS – PAYROLL AND REMUNERATION POLICY (v1.0)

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

3. ATTENDANCE, 10-MINUTE GRACE ENTRY & LATE ARRIVALS
3.1 Daily 10-Minute Grace Entry: Up to 10 minutes after your scheduled shift start time is allowed without being marked late (e.g., if shift starts at 9:00 AM, arriving up to 9:10 AM is on time).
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
• Any violation of company rules may lead to appropriate disciplinary action.`,
  effectiveDate: '2026-04-01',
  status: 'Published',
  createdBy: 'ceo@topclues.in',
  createdAt: new Date().toISOString(),
  publishedBy: 'ceo@topclues.in',
  publishedAt: new Date().toISOString(),
  contentHash: 'hash_v1_topclues_2026',
};

export const INITIAL_SEED_STAFF: Omit<StaffProfile, 'createdAt' | 'updatedAt'>[] = [
  {
    id: 'staff_emp001',
    employeeCode: 'TCS-101',
    fullName: 'Rahul Sharma',
    googleEmail: 'rahul.sharma@topclues.in',
    personalEmail: 'rahul.personal@gmail.com',
    mobile: '+91 98201 11223',
    department: 'Engineering',
    designation: 'Senior Frontend Engineer',
    reportingManager: 'Arunav Kumar',
    dateOfJoining: '2024-06-15',
    employmentType: 'Full-Time',
    workLocation: 'Bengaluru HQ',
    monthlySalary: 62000,
    salaryEffectiveDate: '2026-04-01',
    status: 'Active',
    bankName: 'HDFC Bank',
    accountHolderName: 'Rahul Sharma',
    accountNumberMasked: 'XXXXXX4892',
    ifsc: 'HDFC0001234',
    branchName: 'Koramangala Branch',
    accountType: 'Savings',
    bankVerificationStatus: 'Verified',
    verifiedBy: 'unicorn@topclues.in',
    verifiedAt: '2026-04-02T10:00:00Z',
  },
  {
    id: 'staff_emp002',
    employeeCode: 'TCS-102',
    fullName: 'Ananya Sen',
    googleEmail: 'ananya.sen@topclues.in',
    personalEmail: 'ananya.sen98@gmail.com',
    mobile: '+91 97110 55667',
    department: 'Product',
    designation: 'Product Operations Lead',
    reportingManager: 'Arunav Kumar',
    dateOfJoining: '2024-09-01',
    employmentType: 'Full-Time',
    workLocation: 'Bengaluru HQ',
    monthlySalary: 55000,
    salaryEffectiveDate: '2026-04-01',
    status: 'Active',
    bankName: 'ICICI Bank',
    accountHolderName: 'Ananya Sen',
    accountNumberMasked: 'XXXXXX8120',
    ifsc: 'ICIC0000456',
    branchName: 'Indiranagar Branch',
    accountType: 'Savings',
    bankVerificationStatus: 'Verified',
    verifiedBy: 'marketing@topclues.in',
    verifiedAt: '2026-04-02T10:30:00Z',
  },
  {
    id: 'staff_emp003',
    employeeCode: 'TCS-103',
    fullName: 'Vikram Patel',
    googleEmail: 'vikram.patel@topclues.in',
    personalEmail: 'vikram.patel@gmail.com',
    mobile: '+91 98450 99887',
    department: 'Quality Assurance',
    designation: 'QA Automation Engineer',
    reportingManager: 'Rahul Sharma',
    dateOfJoining: '2025-01-10',
    employmentType: 'Full-Time',
    workLocation: 'Bengaluru HQ',
    monthlySalary: 42000,
    salaryEffectiveDate: '2026-04-01',
    status: 'Active',
    bankName: 'State Bank of India',
    accountHolderName: 'Vikram Patel',
    accountNumberMasked: 'XXXXXX3341',
    ifsc: 'SBIN0004567',
    branchName: 'HSR Layout Branch',
    accountType: 'Savings',
    bankVerificationStatus: 'Verified',
    verifiedBy: 'unicorn@topclues.in',
    verifiedAt: '2026-04-02T11:00:00Z',
  },
  {
    id: 'staff_ceo',
    employeeCode: 'TCS-001',
    fullName: 'Arunav Kumar (CEO)',
    googleEmail: 'ceo@topclues.in',
    department: 'Executive Leadership',
    designation: 'Chief Executive Officer',
    dateOfJoining: '2024-01-01',
    employmentType: 'Full-Time',
    workLocation: 'Bengaluru HQ',
    monthlySalary: 125000,
    salaryEffectiveDate: '2026-04-01',
    status: 'Active',
    bankName: 'Axis Bank',
    accountHolderName: 'Arunav Kumar',
    accountNumberMasked: 'XXXXXX9012',
    ifsc: 'UTIB0000123',
    branchName: 'MG Road Branch',
    accountType: 'Current',
    bankVerificationStatus: 'Verified',
    verifiedBy: 'ceo@topclues.in',
    verifiedAt: '2026-04-01T09:00:00Z',
  },
  {
    id: 'staff_emp004',
    employeeCode: 'TCS-104',
    fullName: 'Raj',
    googleEmail: 'raj@topclues.in',
    personalEmail: 'raj.personal@gmail.com',
    mobile: '+91 98765 43210',
    department: 'Engineering',
    designation: 'Software Engineer',
    reportingManager: 'Rahul Sharma',
    dateOfJoining: '2024-01-01',
    employmentType: 'Full-Time',
    workLocation: 'Bengaluru HQ',
    monthlySalary: 31000,
    salaryEffectiveDate: '2024-01-01',
    status: 'Active',
    bankName: 'HDFC Bank',
    accountHolderName: 'Raj',
    accountNumberMasked: 'XXXXXX5678',
    ifsc: 'HDFC0001234',
    branchName: 'Koramangala Branch',
    accountType: 'Savings',
    bankVerificationStatus: 'Verified',
    verifiedBy: 'unicorn@topclues.in',
    verifiedAt: '2024-01-02T10:00:00Z',
  },
];

export function buildInitialSeedPayrollData(): {
  period: PayrollPeriod;
  records: PayrollRecord[];
} {
  const julyPeriodId = '2026-07';
  const records: PayrollRecord[] = [];
  const now = new Date().toISOString();

  let sumBase = 0;
  let sumAdd = 0;
  let sumDed = 0;
  let sumNet = 0;

  for (const staff of INITIAL_SEED_STAFF) {
    const isRahul = staff.employeeCode === 'TCS-101';
    const isAnanya = staff.employeeCode === 'TCS-102';
    const isRaj = staff.employeeCode === 'TCS-104' || staff.fullName.toLowerCase() === 'raj';

    const inputs = {
      monthlySalary: staff.monthlySalary,
      lwpDays: isRaj ? 4 : 0,
      clDays: isRaj ? 4 : (isRahul ? 1 : 2),
      elCount: isRaj ? 2 : (isRahul ? 1 : 0),
      lateCount: isRaj ? 0 : (isRahul ? 3 : 1),
      extraBreakHours: isRaj ? 0 : (isAnanya ? 1.5 : 0),
      earlyLeaveHours: isRaj ? 14 : 0,
      extraPayment: isRaj ? 0 : (isRahul ? 1000 : 0),
      extraHours: isRaj ? 8 : (isRahul ? 4 : 0),
      holidayWorkingDays: isRaj ? 1 : 0,
      outdoorWorkingDays: isRaj ? 0.5 : (isAnanya ? 1 : 0),
      holidayWorkingHours: isRaj ? 0.5 : 0,
      remarks: isRaj ? 'July 2026 Regular Operations - Raj' : 'July 2026 Regular Operations',
    };

    const calc = calculatePayroll(inputs, 31, DEFAULT_PAYROLL_RULES);

    sumBase += inputs.monthlySalary;
    sumAdd += calc.grossAdditions;
    sumDed += calc.totalDeductions;
    sumNet += calc.netSalary;

    records.push({
      id: staff.id,
      periodId: julyPeriodId,
      staffId: staff.id,
      employeeCode: staff.employeeCode,
      fullName: staff.fullName,
      department: staff.department,
      designation: staff.designation,
      dateOfJoining: staff.dateOfJoining,
      bankName: staff.bankName,
      accountNumberMasked: staff.accountNumberMasked,
      ifsc: staff.ifsc,
      ...inputs,
      ...calc,
      slipVersion: 1,
      slipStatus: 'Generated',
      emailStatus: 'NotSent',
      termsVersionId: INITIAL_TERMS_V1.id,
      ruleVersionId: DEFAULT_PAYROLL_RULES.id,
      updatedAt: now,
    });
  }

  const period: PayrollPeriod = {
    id: julyPeriodId,
    month: 'July',
    year: 2026,
    daysInMonth: 31,
    status: 'Calculated',
    ruleVersionId: DEFAULT_PAYROLL_RULES.id,
    termsVersionId: INITIAL_TERMS_V1.id,
    totalEmployees: INITIAL_SEED_STAFF.length,
    totalBaseSalary: sumBase,
    totalAdditions: sumAdd,
    totalDeductions: sumDed,
    totalNetPayout: sumNet,
    createdBy: 'ceo@topclues.in',
    createdAt: now,
  };

  return { period, records };
}

/**
 * Initializes the database with default company settings, rules, and terms if missing.
 * Must run after a SUPER_ADMIN has signed in — RLS blocks anonymous writes.
 * Does not seed demo staff or demo payroll records.
 */
export async function seedInitialDatabaseIfNeeded(): Promise<void> {
  try {
    const existing = await getCompanySettings();
    if (existing) return;

    await saveCompanySettings(DEFAULT_COMPANY_SETTINGS);
    await savePayrollRules(DEFAULT_PAYROLL_RULES);
    await saveTerm(INITIAL_TERMS_V1);
  } catch (error) {
    console.warn('Database seed check completed with note:', error);
  }
}
