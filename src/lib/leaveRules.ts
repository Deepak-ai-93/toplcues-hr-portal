import { LeaveBalance, LeaveDuration, LeaveRequest, LeaveType, PayrollRuleConfig } from '../types';

export const DEFAULT_CL_ALLOWANCE = 1;
export const DEFAULT_EL_ALLOWANCE = 1;
export const MIN_HOURLY_LEAVE_HOURS = 0.5;
export const MAX_HOURLY_LEAVE_HOURS = 4;
export const MAX_HOURLY_LEAVES_PER_MONTH = 4;

export interface LeaveAllowance {
  clAllowed: number;
  elAllowed: number;
}

export interface LeaveDraft {
  leaveType: LeaveType;
  leaveDuration?: LeaveDuration;
  leaveHours?: number;
  startDate: string;
  endDate: string;
  reason: string;
}

export interface LeaveCutoffConfig {
  timeZone?: string;
  cutoffTime?: string;
  enabled?: boolean;
  now?: Date;
}

export const DEFAULT_COMPANY_TIMEZONE = 'Asia/Kolkata';
export const DEFAULT_NEXT_DAY_CUTOFF_TIME = '19:00';
export const NEXT_DAY_CUTOFF_BANNER =
  'Since you are applying for next-day leave after the 7 PM cutoff, only Emergency Leave is available.';

export function getLeaveAllowance(rules: PayrollRuleConfig): LeaveAllowance {
  return {
    clAllowed: Number.isFinite(rules.clAllowedPerMonth) ? rules.clAllowedPerMonth : DEFAULT_CL_ALLOWANCE,
    elAllowed: Number.isFinite(rules.elAllowedWithinCL) ? rules.elAllowedWithinCL : DEFAULT_EL_ALLOWANCE,
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function getLocalDateAndTime(
  now: Date = new Date(),
  timeZone: string = DEFAULT_COMPANY_TIMEZONE
): { date: string; timeMinutes: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  const hour = Number(get('hour')) % 24;
  const minute = Number(get('minute'));
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    timeMinutes: hour * 60 + minute,
  };
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  const ms = Date.parse(`${isoDate}T00:00:00Z`);
  if (!Number.isFinite(ms)) return isoDate;
  return new Date(ms + days * DAY_MS).toISOString().slice(0, 10);
}

function parseCutoffMinutes(cutoffTime: string = DEFAULT_NEXT_DAY_CUTOFF_TIME): number {
  const [hhStr, mmStr] = cutoffTime.split(':');
  const hh = Number.parseInt(hhStr ?? '19', 10);
  const mm = Number.parseInt(mmStr ?? '0', 10);
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return 19 * 60;
  return Math.max(0, Math.min(23, hh)) * 60 + Math.max(0, Math.min(59, mm));
}

export function isNextDayAfterCutoff(
  startDate: string,
  config?: LeaveCutoffConfig
): boolean {
  if (!startDate || config?.enabled === false) return false;
  const tz = config?.timeZone || DEFAULT_COMPANY_TIMEZONE;
  const cutoffMinutes = parseCutoffMinutes(config?.cutoffTime || DEFAULT_NEXT_DAY_CUTOFF_TIME);
  const { date: localToday, timeMinutes } = getLocalDateAndTime(config?.now || new Date(), tz);
  const localTomorrow = addDaysToIsoDate(localToday, 1);
  return startDate === localToday || (startDate === localTomorrow && timeMinutes >= cutoffMinutes);
}

export function countInclusiveDays(startDate: string, endDate: string): number {
  if (!startDate || !endDate) return 0;
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 0;
  return Math.floor((end - start) / DAY_MS) + 1;
}

export function monthOf(date: string): string {
  return date.slice(0, 7);
}

function countedRequests(requests: LeaveRequest[], month: string): LeaveRequest[] {
  return requests.filter(
    (request) =>
      request.leaveMonth === month &&
      (request.status === 'PENDING' || request.status === 'HR_APPROVED' || request.status === 'APPROVED')
  );
}

export function countHourlyLeavesInMonth(requests: LeaveRequest[], month: string): number {
  return countedRequests(requests, month).filter((request) => request.leaveDuration === 'HOURLY').length;
}

export function summarizeLeaveBalance(
  requests: LeaveRequest[],
  rules: PayrollRuleConfig,
  month: string
): LeaveBalance {
  const inMonth = countedRequests(requests, month);
  const sum = (type: LeaveType) =>
    inMonth.filter((request) => request.leaveType === type).reduce((total, request) => total + request.days, 0);

  const { clAllowed, elAllowed } = getLeaveAllowance(rules);
  const clDays = sum('CL');
  const elDays = sum('EL');
  const elWithinCl = Math.min(elDays, elAllowed);
  const clRemaining = Math.max(0, clAllowed - clDays - elWithinCl);

  return {
    month,
    clAllowed,
    elAllowed,
    clDays,
    elDays,
    elWithinCl,
    lwpDays: sum('LWP'),
    clRemaining,
    elRemaining: Math.max(0, elAllowed - elDays),
  };
}

export function validateLeaveDraft(
  draft: LeaveDraft,
  rules: PayrollRuleConfig,
  requests: LeaveRequest[],
  cutoffConfig?: LeaveCutoffConfig
): string[] {
  const errors: string[] = [];

  if (!draft.startDate || !draft.endDate) {
    errors.push('Start and end dates are required.');
    return errors;
  }
  if (draft.endDate < draft.startDate) {
    errors.push('End date must be on or after the start date.');
  }
  if (monthOf(draft.startDate) !== monthOf(draft.endDate)) {
    errors.push('Leave must start and end within the same calendar month.');
  }
  if (!draft.reason.trim()) {
    errors.push('A reason is required.');
  }
  const duration = draft.leaveDuration ?? 'FULL_DAY';
  if (duration !== 'FULL_DAY' && draft.startDate !== draft.endDate) {
    errors.push(
      duration === 'HOURLY'
        ? 'Hourly leave must start and end on the same date.'
        : 'Half-day leave must start and end on the same date.'
    );
  }
  if (duration === 'HOURLY') {
    const hrs = Number(draft.leaveHours);
    if (!Number.isFinite(hrs) || hrs < MIN_HOURLY_LEAVE_HOURS || hrs > MAX_HOURLY_LEAVE_HOURS) {
      errors.push(
        `Hourly leave must be between ${MIN_HOURLY_LEAVE_HOURS} and ${MAX_HOURLY_LEAVE_HOURS} hours (minimum 30 minutes).`
      );
    }
    const hourlyUsed = countHourlyLeavesInMonth(requests, monthOf(draft.startDate));
    if (hourlyUsed >= MAX_HOURLY_LEAVES_PER_MONTH) {
      errors.push(
        `Hourly leave limit exceeded: maximum ${MAX_HOURLY_LEAVES_PER_MONTH} hourly leaves allowed per month (${hourlyUsed} already used/pending).`
      );
    }
    return errors;
  }
  if (
    cutoffConfig &&
    duration !== 'SECOND_HALF' &&
    isNextDayAfterCutoff(draft.startDate, cutoffConfig) &&
    draft.leaveType === 'CL'
  ) {
    errors.push(NEXT_DAY_CUTOFF_BANNER);
  }
  if (errors.length > 0) return errors;

  const isShortNotice = cutoffConfig ? isNextDayAfterCutoff(draft.startDate, cutoffConfig) : false;
  const days =
    duration === 'SECOND_HALF'
      ? 0.5
      : duration === 'FIRST_HALF'
      ? isShortNotice
        ? 1
        : 0.5
      : countInclusiveDays(draft.startDate, draft.endDate);
  if (days <= 0) return ['Invalid date range.'];

  const month = monthOf(draft.startDate);
  const existing = countedRequests(requests, month);
  const existingCl = existing
    .filter((request) => request.leaveType === 'CL')
    .reduce((total, request) => total + request.days, 0);
  const existingEl = existing
    .filter((request) => request.leaveType === 'EL')
    .reduce((total, request) => total + request.days, 0);

  const clDays = existingCl + (draft.leaveType === 'CL' ? days : 0);
  const elDays = existingEl + (draft.leaveType === 'EL' ? days : 0);
  const { clAllowed, elAllowed } = getLeaveAllowance(rules);

  if (draft.leaveType === 'EL' && elDays > elAllowed) {
    errors.push(`EL limit exceeded: ${elDays} of ${elAllowed} day(s) for ${month}.`);
  }
  if (
    (draft.leaveType === 'CL' || draft.leaveType === 'EL') &&
    clDays + Math.min(elDays, elAllowed) > clAllowed
  ) {
    errors.push(
      `CL limit exceeded: ${clDays} CL + ${Math.min(elDays, elAllowed)} EL (within CL allowance) exceeds ${clAllowed} days for ${month}.`
    );
  }

  return errors;
}

export interface AutoLeaveClassification {
  leaveType: LeaveType;
  leaveDuration: LeaveDuration;
  leaveHours?: number;
  effectiveDays: number;
  label: string;
  explanation: string;
}

export function determineAutoLeaveType(
  startDate: string,
  endDate: string,
  rules: PayrollRuleConfig,
  requests: LeaveRequest[],
  cutoffConfig?: LeaveCutoffConfig,
  leaveDuration: LeaveDuration = 'FULL_DAY',
  leaveHours: number = 1
): AutoLeaveClassification {
  if (leaveDuration === 'HOURLY') {
    const safeHours = Math.max(
      MIN_HOURLY_LEAVE_HOURS,
      Math.min(MAX_HOURLY_LEAVE_HOURS, Number.isFinite(leaveHours) ? leaveHours : 1)
    );
    const rate = Number.isFinite(rules.earlyLeaveRatePerHour) ? rules.earlyLeaveRatePerHour : 50;
    const hourlyUsed = countHourlyLeavesInMonth(requests, monthOf(startDate));
    const hourlyRemaining = Math.max(0, MAX_HOURLY_LEAVES_PER_MONTH - hourlyUsed);
    return {
      leaveType: 'LWP',
      leaveDuration: 'HOURLY',
      leaveHours: safeHours,
      effectiveDays: 0,
      label: `Hourly Leave (${safeHours} hr${safeHours === 1 ? '' : 's'})`,
      explanation:
        hourlyRemaining > 0
          ? `Deducted as ${safeHours} hr(s) at ₹${rate}/hr (${hourlyRemaining} of ${MAX_HOURLY_LEAVES_PER_MONTH} monthly hourly leaves remaining).`
          : `Monthly limit reached: ${hourlyUsed} of ${MAX_HOURLY_LEAVES_PER_MONTH} hourly leaves already used/pending this month.`,
    };
  }
  const month = monthOf(startDate);
  const isShortNotice = Boolean(cutoffConfig && isNextDayAfterCutoff(startDate, cutoffConfig));

  const effectiveDays =
    leaveDuration === 'FIRST_HALF' && isShortNotice
      ? 1
      : leaveDuration === 'FULL_DAY'
      ? Math.max(1, countInclusiveDays(startDate, endDate))
      : 0.5;
  const balance = summarizeLeaveBalance(requests, rules, month);
  const canUseEl = effectiveDays <= balance.clRemaining && effectiveDays <= balance.elRemaining;

  if (isShortNotice && leaveDuration !== 'SECOND_HALF') {
    if (canUseEl) {
      if (leaveDuration === 'FIRST_HALF') {
        return {
          leaveType: 'EL',
          leaveDuration,
          effectiveDays: 1,
          label: 'Full-Day Emergency Leave (EL — 1.0 day)',
          explanation: 'First-half leave requested same morning or after 7 PM previous day is treated as full-day EL.',
        };
      }
      return {
        leaveType: 'EL',
        leaveDuration,
        effectiveDays,
        label: 'Emergency Leave (EL)',
        explanation: `Same-day or post-7 PM next-day leave is classified as Emergency Leave (${balance.clRemaining} CL/EL slot remaining).`,
      };
    }

    return {
      leaveType: 'LWP',
      leaveDuration,
      effectiveDays,
      label:
        leaveDuration === 'FIRST_HALF'
          ? 'Full-Day Leave Without Pay (LWP — 1.0 day)'
          : 'Leave Without Pay (LWP)',
      explanation:
        'Monthly CL/EL allowance is already used (CL + EL cannot exceed monthly allowance); classified as Leave Without Pay.',
    };
  }

  if (effectiveDays <= balance.clRemaining) {
    return {
      leaveType: 'CL',
      leaveDuration,
      effectiveDays,
      label: `Casual Leave (CL${leaveDuration !== 'FULL_DAY' ? ' — Half Day' : ''})`,
      explanation: `Covered by your Casual Leave balance (${balance.clRemaining} day(s) remaining this month).`,
    };
  }

  return {
    leaveType: 'LWP',
    leaveDuration,
    effectiveDays,
    label: `Leave Without Pay (LWP${leaveDuration !== 'FULL_DAY' ? ' — Half Day' : ''})`,
    explanation: 'Casual Leave allowance for this month is exhausted; classified as Leave Without Pay.',
  };
}

export interface PlannedLeaveSegment {
  leaveType: LeaveType;
  leaveDuration: LeaveDuration;
  leaveHours?: number;
  startDate: string;
  endDate: string;
  effectiveDays: number;
  label: string;
}

export interface AutoLeavePlan {
  segments: PlannedLeaveSegment[];
  isSplit: boolean;
  totalDays: number;
  primaryClassification: AutoLeaveClassification;
  explanation: string;
}

/**
 * Plans one or more leave requests for the selected date range so that
 * multi-day FULL_DAY requests automatically consume remaining whole-day
 * CL/EL balance first and place only the excess days into LWP.
 */
export function planLeaveSegments(
  startDate: string,
  endDate: string,
  rules: PayrollRuleConfig,
  requests: LeaveRequest[],
  cutoffConfig?: LeaveCutoffConfig,
  leaveDuration: LeaveDuration = 'FULL_DAY',
  leaveHours: number = 1
): AutoLeavePlan {
  const primary = determineAutoLeaveType(
    startDate,
    endDate,
    rules,
    requests,
    cutoffConfig,
    leaveDuration,
    leaveHours
  );

  const month = monthOf(startDate);
  const sameMonth = Boolean(startDate && endDate && month === monthOf(endDate));
  const totalDays = leaveDuration === 'FULL_DAY' ? countInclusiveDays(startDate, endDate) : primary.effectiveDays;

  if (leaveDuration === 'FULL_DAY' && sameMonth && totalDays > 1) {
    const balance = summarizeLeaveBalance(requests, rules, month);
    const isShortNotice = Boolean(cutoffConfig && isNextDayAfterCutoff(startDate, cutoffConfig));

    // Only whole-day paid slots can split a FULL_DAY multi-day range cleanly
    const paidType: LeaveType | null = isShortNotice
      ? Math.floor(Math.min(balance.clRemaining, balance.elRemaining)) >= 1
        ? 'EL'
        : null
      : Math.floor(balance.clRemaining) >= 1
      ? 'CL'
      : null;

    const maxPaidDays =
      paidType === 'EL'
        ? Math.floor(Math.min(balance.clRemaining, balance.elRemaining))
        : paidType === 'CL'
        ? Math.floor(balance.clRemaining)
        : 0;

    if (paidType && maxPaidDays >= 1 && totalDays > maxPaidDays) {
      const paidEndDate = addDaysToIsoDate(startDate, maxPaidDays - 1);
      const lwpStartDate = addDaysToIsoDate(startDate, maxPaidDays);
      const lwpDays = totalDays - maxPaidDays;

      const paidLabel =
        paidType === 'EL'
          ? `Emergency Leave (EL — ${maxPaidDays} day${maxPaidDays === 1 ? '' : 's'})`
          : `Casual Leave (CL — ${maxPaidDays} day${maxPaidDays === 1 ? '' : 's'})`;
      const lwpLabel = `Leave Without Pay (LWP — ${lwpDays} day${lwpDays === 1 ? '' : 's'})`;

      return {
        segments: [
          {
            leaveType: paidType,
            leaveDuration: 'FULL_DAY',
            startDate,
            endDate: paidEndDate,
            effectiveDays: maxPaidDays,
            label: paidLabel,
          },
          {
            leaveType: 'LWP',
            leaveDuration: 'FULL_DAY',
            startDate: lwpStartDate,
            endDate,
            effectiveDays: lwpDays,
            label: lwpLabel,
          },
        ],
        isSplit: true,
        totalDays,
        primaryClassification: primary,
        explanation: isShortNotice
          ? `Uses your remaining ${maxPaidDays} ${paidType} day${maxPaidDays === 1 ? '' : 's'} first (short notice) and submits the remaining ${lwpDays} day${lwpDays === 1 ? '' : 's'} as LWP.`
          : `Uses your remaining ${maxPaidDays} ${paidType} day${maxPaidDays === 1 ? '' : 's'} first and submits the remaining ${lwpDays} day${lwpDays === 1 ? '' : 's'} as LWP.`,
      };
    }
  }

  return {
    segments: [
      {
        leaveType: primary.leaveType,
        leaveDuration: primary.leaveDuration,
        leaveHours: primary.leaveHours,
        startDate,
        endDate: leaveDuration === 'FULL_DAY' ? endDate : startDate,
        effectiveDays: primary.effectiveDays,
        label: primary.label,
      },
    ],
    isSplit: false,
    totalDays: primary.effectiveDays,
    primaryClassification: primary,
    explanation: primary.explanation,
  };
}

export interface FriendlyLeaveError {
  title: string;
  why: string;
  steps: string[];
  raw: string;
}

interface LeaveErrorRule {
  test: (msg: string) => boolean;
  build: (raw: string) => Omit<FriendlyLeaveError, 'raw'>;
}

const LEAVE_ERROR_RULES: LeaveErrorRule[] = [
  {
    test: (m) => m.includes('cl limit exceeded') || m.includes('monthly cl/el allowance'),
    build: () => ({
      title: 'Monthly Paid Leave (CL/EL) Limit Reached',
      why: 'Company policy allows 1 paid leave day total per month (either 1 CL or 1 EL — not both). Your monthly allowance is already used.',
      steps: [
        'Check your monthly balance shown in the info box below.',
        'Submit this request as Leave Without Pay (LWP) (1× per-day salary deduction), or choose a date in the next month.',
      ],
    }),
  },
  {
    test: (m) => m.includes('el limit exceeded'),
    build: () => ({
      title: 'Monthly Emergency Leave (EL) Limit Reached',
      why: 'Only 1 Emergency Leave (EL) per month is covered within your monthly paid leave allowance.',
      steps: [
        'Additional short-notice leaves must be submitted as Leave Without Pay (LWP).',
        'Re-select your dates so the form classifies the request as LWP, then submit again.',
      ],
    }),
  },
  {
    test: (m) => m.includes('7 pm cutoff') || m.includes('short-notice leave'),
    build: () => ({
      title: '7:00 PM Cutoff — Casual Leave (CL) Not Allowed',
      why: 'Requests for today or for tomorrow after 7:00 PM IST are treated as short-notice leave and cannot use CL.',
      steps: [
        'Short-notice leave uses Emergency Leave (EL) if your 1-day monthly slot is free, or Leave Without Pay (LWP) if already used.',
        'Note: First-Half short-notice leave counts as 1.0 full day.',
      ],
    }),
  },
  {
    test: (m) => m.includes('hourly leave limit') || m.includes('maximum 4 hourly leaves'),
    build: () => ({
      title: 'Monthly Hourly Leave Limit Reached (Max 4/Month)',
      why: 'You can take at most 4 hourly leaves per calendar month (pending and approved combined).',
      steps: [
        'Switch Leave Duration to Full Day, First Half, or Second Half instead of Hourly.',
        'Or wait until next month when your 4 hourly leave slots reset.',
      ],
    }),
  },
  {
    test: (m) => m.includes('hourly leave must be between'),
    build: () => ({
      title: 'Invalid Hourly Leave Duration',
      why: 'Hourly leave must be between 0.5 hours (30 minutes) and 4.0 hours per request.',
      steps: [
        'Enter a duration between 0.5 and 4.0 in 0.5-hour steps (e.g. 0.5, 1, 1.5, 2).',
        'If you need more than 4 hours, select Half Day or Full Day.',
      ],
    }),
  },
  {
    test: (m) => m.includes('overlap'),
    build: () => ({
      title: 'Leave Dates Overlap an Existing Request',
      why: 'You already have a Pending, HR-Approved, or Approved leave covering one or more of these dates.',
      steps: [
        'Check your Leave Calendar or the existing leave box above for those dates.',
        'Pick non-overlapping dates, or cancel the existing pending request first.',
      ],
    }),
  },
  {
    test: (m) => m.includes('same calendar month'),
    build: () => ({
      title: 'Leave Spans Across Two Months',
      why: 'Leave requests must start and end within the same calendar month for monthly payroll calculation.',
      steps: [
        'Submit one request up to the last day of the first month.',
        'Submit a second request starting from the 1st of the next month.',
      ],
    }),
  },
  {
    test: (m) => m.includes('past leave dates') || m.includes('past dates'),
    build: () => ({
      title: 'Cannot Apply for Past Dates',
      why: 'Employees can only apply for today or future dates.',
      steps: [
        'Select today’s date or a future date.',
        'If you missed applying for a past leave, ask HR to submit it on your behalf.',
      ],
    }),
  },
  {
    test: (m) => m.includes('same date') || m.includes('single date'),
    build: () => ({
      title: 'Single Date Required for Half-Day / Hourly Leave',
      why: 'Half-day and hourly leaves can only be applied for one date at a time.',
      steps: [
        'Set Start Date and End Date to the same date, or switch Leave Duration to Full Day.',
      ],
    }),
  },
  {
    test: (m) => m.includes('end date must be on or after') || m.includes('invalid leave date range'),
    build: () => ({
      title: 'Invalid Date Range',
      why: 'End Date cannot be earlier than Start Date.',
      steps: [
        'Set End Date to the same day as Start Date or a later date.',
      ],
    }),
  },
  {
    test: (m) => m.includes('reason is required'),
    build: () => ({
      title: 'Leave Reason Required',
      why: 'HR and management require a brief reason before reviewing any leave request.',
      steps: [
        'Enter a short reason in the Reason / Message box and click Submit Leave.',
      ],
    }),
  },
];

/**
 * Converts a raw validation or RPC leave error into a plain-language,
 * step-by-step explanation aligned with HR_RULES_AND_POLICY.md.
 */
export function formatLeaveError(rawError: string): FriendlyLeaveError {
  const raw = rawError.trim();
  const normalized = raw.toLowerCase();
  const matched = LEAVE_ERROR_RULES.find((rule) => rule.test(normalized));
  if (matched) {
    return { ...matched.build(raw), raw };
  }
  return {
    title: 'Unable to Submit Leave Request',
    why: raw || 'An unexpected error occurred while submitting your leave request.',
    steps: [
      'Review your selected dates, leave duration, and reason, then try again.',
      'If the issue continues, share this message with HR.',
    ],
    raw,
  };
}
