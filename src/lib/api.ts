/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  AuditLogEntry,
  BankChangeRequest,
  CompanySettings,
  EmailJob,
  LeaveRequest,
  LeaveType,
  PayrollPeriod,
  PayrollRateHistoryEntry,
  PayrollRecord,
  PayrollRuleConfig,
  ResignationRequest,
  SalaryHistoryEntry,
  StaffProfile,
  TermsVersion,
  UserProfile,
  UserRoleEntry
} from '../types';
import { amountToIndianWords, calculatePayroll, DEFAULT_PAYROLL_RULES } from './payrollCalculator';
import { supabase } from './supabase';

interface SupabaseError {
  message: string;
}

const CAMEL_KEY_OVERRIDES: Record<string, string> = {
  el_allowed_within_cl: 'elAllowedWithinCL',
  excess_el_multiplier: 'excessELMultiplier',
  allowed_el_within_cl: 'allowedELWithinCL',
  excess_cl_days: 'excessCLDays',
  excess_cl_deduction: 'excessCLDeduction',
  extra_el_count: 'extraELCount',
  extra_el_deduction: 'extraELDeduction',
  photo_url: 'photoURL',
};

function toSnakeCase(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1_$2')
    .toLowerCase();
}

function toCamelCase(key: string): string {
  if (CAMEL_KEY_OVERRIDES[key]) return CAMEL_KEY_OVERRIDES[key];
  return key.replace(/_([a-z0-9])/g, (_, char: string) => char.toUpperCase());
}

function mapKeys(value: unknown, mapper: (key: string) => string): unknown {
  if (Array.isArray(value)) return value.map((item) => mapKeys(item, mapper));
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      out[mapper(key)] = mapKeys(val, mapper);
    }
    return out;
  }
  return value;
}

function snakeize(value: unknown): unknown {
  return mapKeys(value, toSnakeCase);
}

function camelize<T>(value: unknown): T {
  return mapKeys(value, toCamelCase) as T;
}

function num(value: unknown, fallback: number = 0): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function normalizeRules(raw: PayrollRuleConfig): PayrollRuleConfig {
  return {
    ...raw,
    clAllowedPerMonth: num(raw.clAllowedPerMonth, DEFAULT_PAYROLL_RULES.clAllowedPerMonth),
    elAllowedWithinCL: num(raw.elAllowedWithinCL, DEFAULT_PAYROLL_RULES.elAllowedWithinCL),
    excessELMultiplier: num(raw.excessELMultiplier, DEFAULT_PAYROLL_RULES.excessELMultiplier),
    lateAllowedGrace: num(raw.lateAllowedGrace, DEFAULT_PAYROLL_RULES.lateAllowedGrace),
    latesPerDeductionBlock: Math.max(
      1,
      num(raw.latesPerDeductionBlock, DEFAULT_PAYROLL_RULES.latesPerDeductionBlock)
    ),
    latePenaltyDaysPerPair: num(
      raw.latePenaltyDaysPerPair,
      DEFAULT_PAYROLL_RULES.latePenaltyDaysPerPair
    ),
    extraBreakRatePerHour: num(
      raw.extraBreakRatePerHour,
      DEFAULT_PAYROLL_RULES.extraBreakRatePerHour
    ),
    earlyLeaveRatePerHour: num(
      raw.earlyLeaveRatePerHour,
      DEFAULT_PAYROLL_RULES.earlyLeaveRatePerHour
    ),
    extraHoursRatePerHour: num(
      raw.extraHoursRatePerHour,
      DEFAULT_PAYROLL_RULES.extraHoursRatePerHour
    ),
    holidayWorkingDayMultiplier: num(
      raw.holidayWorkingDayMultiplier,
      DEFAULT_PAYROLL_RULES.holidayWorkingDayMultiplier
    ),
    outdoorWorkRatePerDay: num(
      raw.outdoorWorkRatePerDay,
      DEFAULT_PAYROLL_RULES.outdoorWorkRatePerDay
    ),
    holidayHourlyRate: num(raw.holidayHourlyRate, DEFAULT_PAYROLL_RULES.holidayHourlyRate),
  };
}

function normalizeStaff(raw: StaffProfile): StaffProfile {
  return {
    ...raw,
    monthlySalary: num(raw.monthlySalary, 0),
  };
}

function normalizePeriod(raw: PayrollPeriod): PayrollPeriod {
  return {
    ...raw,
    year: num(raw.year, 2026),
    daysInMonth: num(raw.daysInMonth, 30),
    totalEmployees: num(raw.totalEmployees, 0),
    totalBaseSalary: num(raw.totalBaseSalary, 0),
    totalAdditions: num(raw.totalAdditions, 0),
    totalDeductions: num(raw.totalDeductions, 0),
    totalNetPayout: num(raw.totalNetPayout, 0),
  };
}

function normalizeRecord(raw: PayrollRecord): PayrollRecord {
  return {
    ...raw,
    department: raw.department ?? '',
    designation: raw.designation ?? '',
    dateOfJoining: raw.dateOfJoining ? raw.dateOfJoining : (null as unknown as string),
    bankName: raw.bankName ?? (null as unknown as string),
    accountNumberMasked: raw.accountNumberMasked ?? (null as unknown as string),
    ifsc: raw.ifsc ?? (null as unknown as string),
    remarks: raw.remarks ?? (null as unknown as string),
    monthlySalary: num(raw.monthlySalary, 0),
    lwpDays: num(raw.lwpDays, 0),
    clDays: num(raw.clDays, 0),
    elCount: num(raw.elCount, 0),
    lateCount: Math.max(0, Math.round(num(raw.lateCount, 0))),
    extraBreakHours: num(raw.extraBreakHours, 0),
    earlyLeaveHours: num(raw.earlyLeaveHours, 0),
    extraPayment: num(raw.extraPayment, 0),
    extraHours: num(raw.extraHours, 0),
    holidayWorkingDays: num(raw.holidayWorkingDays, 0),
    outdoorWorkingDays: num(raw.outdoorWorkingDays, 0),
    holidayWorkingHours: num(raw.holidayWorkingHours, 0),
    payrollDays: Math.max(1, Math.round(num(raw.payrollDays, 30))),
    perDaySalary: num(raw.perDaySalary, 0),
    lwpDeduction: num(raw.lwpDeduction, 0),
    allowedELWithinCL: num(raw.allowedELWithinCL, 0),
    excessCLDays: num(raw.excessCLDays, 0),
    excessCLDeduction: num(raw.excessCLDeduction, 0),
    extraELCount: num(raw.extraELCount, 0),
    extraELDeduction: num(raw.extraELDeduction, 0),
    chargeableLateDays: num(raw.chargeableLateDays, 0),
    lateDeduction: num(raw.lateDeduction, 0),
    extraBreakDeduction: num(raw.extraBreakDeduction, 0),
    earlyLeaveDeduction: num(raw.earlyLeaveDeduction, 0),
    extraHoursPayment: num(raw.extraHoursPayment, 0),
    holidayDayPayment: num(raw.holidayDayPayment, 0),
    outdoorPayment: num(raw.outdoorPayment, 0),
    holidayHourlyPayment: num(raw.holidayHourlyPayment, 0),
    grossAdditions: num(raw.grossAdditions, 0),
    grossEarnings: num(raw.grossEarnings, 0),
    totalDeductions: num(raw.totalDeductions, 0),
    netSalary: num(raw.netSalary, 0),
    slipVersion: Math.max(1, Math.round(num(raw.slipVersion, 1))),
  };
}

function ensure(data: unknown, error: SupabaseError | null, context: string): void {
  if (error) throw new Error(`${context}: ${error.message}`);
}

async function callRpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message);
  return camelize<T>(data);
}

async function fetchAll<T>(table: string, orderBy?: { column: string; ascending?: boolean }): Promise<T[]> {
  let query = supabase.from(table).select('*');
  if (orderBy) query = query.order(orderBy.column, { ascending: orderBy.ascending ?? true });
  const { data, error } = await query;
  ensure(data, error, `load ${table}`);
  return (data ?? []).map((row) => camelize<T>(row));
}

async function fetchWhere<T>(table: string, column: string, value: string): Promise<T[]> {
  const { data, error } = await supabase.from(table).select('*').eq(column, value);
  ensure(data, error, `load ${table}`);
  return (data ?? []).map((row) => camelize<T>(row));
}

async function fetchById<T>(table: string, id: string): Promise<T | null> {
  const { data, error } = await supabase.from(table).select('*').eq('id', id).maybeSingle();
  ensure(data, error, `load ${table}/${id}`);
  return data ? camelize<T>(data) : null;
}

async function upsertRow(table: string, row: unknown, onConflict?: string): Promise<void> {
  const options = onConflict ? { onConflict } : undefined;
  const { error } = await supabase.from(table).upsert(snakeize(row) as never, options);
  ensure(null, error, `save ${table}`);
}

async function updateRowById(table: string, id: string, patch: unknown): Promise<void> {
  const { error } = await supabase.from(table).update(snakeize(patch) as never).eq('id', id);
  ensure(null, error, `update ${table}`);
}

async function updateRows(table: string, patch: unknown, filters: Record<string, string>): Promise<void> {
  let query = supabase.from(table).update(snakeize(patch) as never);
  for (const [column, value] of Object.entries(filters)) query = query.eq(column, value);
  const { error } = await query;
  ensure(null, error, `update ${table}`);
}

// ---------------------------------------------------------------------------
// Company settings & rules
// ---------------------------------------------------------------------------

export async function getCompanySettings(): Promise<CompanySettings | null> {
  return fetchById<CompanySettings>('company_settings', 'main');
}

export async function saveCompanySettings(settings: CompanySettings): Promise<void> {
  await upsertRow('company_settings', { ...settings, id: 'main' }, 'id');
}

export async function getPayrollRules(id: string): Promise<PayrollRuleConfig | null> {
  const row = await fetchById<PayrollRuleConfig>('payroll_rule_versions', id);
  return row ? normalizeRules(row) : null;
}

export async function savePayrollRules(rules: PayrollRuleConfig): Promise<void> {
  await upsertRow('payroll_rule_versions', normalizeRules(rules), 'id');
}

/**
 * Recalculates and persists all open (Draft / Calculated) payroll periods
 * after a Super Admin updates calculation rules. Finalized / Published / Closed
 * periods retain their immutable snapshot.
 */
export async function recalculateOpenPayrollPeriods(rules: PayrollRuleConfig): Promise<number> {
  const normalizedRules = normalizeRules(rules);
  const periods = await listPayrollPeriods();
  const openPeriods = periods.filter((p) => p.status === 'Draft' || p.status === 'Calculated');

  let updatedCount = 0;
  const now = new Date().toISOString();

  for (const period of openPeriods) {
    const records = await listPayrollRecords(period.id);
    if (records.length === 0) continue;

    const days = period.daysInMonth || 31;
    let sumBase = 0;
    let sumAdd = 0;
    let sumDed = 0;
    let sumNet = 0;

    const updatedRecords = records.map((record) => {
      const calc = calculatePayroll(
        {
          monthlySalary: record.monthlySalary,
          lwpDays: record.lwpDays,
          clDays: record.clDays,
          elCount: record.elCount,
          lateCount: record.lateCount,
          extraBreakHours: record.extraBreakHours,
          earlyLeaveHours: record.earlyLeaveHours,
          extraPayment: record.extraPayment,
          extraHours: record.extraHours,
          holidayWorkingDays: record.holidayWorkingDays,
          outdoorWorkingDays: record.outdoorWorkingDays,
          holidayWorkingHours: record.holidayWorkingHours,
        },
        days,
        normalizedRules
      );

      sumBase += record.monthlySalary || 0;
      sumAdd += calc.grossAdditions;
      sumDed += calc.totalDeductions;
      sumNet += calc.netSalary;

      return {
        ...record,
        ...calc,
        ruleVersionId: normalizedRules.id,
        updatedAt: now,
      };
    });

    await savePayrollRecords(updatedRecords);
    await updatePayrollPeriod(period.id, {
      totalEmployees: updatedRecords.length,
      totalBaseSalary: sumBase,
      totalAdditions: sumAdd,
      totalDeductions: sumDed,
      totalNetPayout: sumNet,
      ruleVersionId: normalizedRules.id,
    });
    updatedCount += 1;
  }

  return updatedCount;
}

// ---------------------------------------------------------------------------
// Staff
// ---------------------------------------------------------------------------

export async function listStaff(): Promise<StaffProfile[]> {
  const rows = await fetchAll<StaffProfile>('staff', { column: 'employee_code' });
  return rows.map(normalizeStaff);
}

export async function getStaffById(id: string): Promise<StaffProfile | null> {
  const row = await fetchById<StaffProfile>('staff', id);
  return row ? normalizeStaff(row) : null;
}

export async function getStaffByEmail(email: string): Promise<StaffProfile | null> {
  const { data, error } = await supabase
    .from('staff')
    .select('*')
    .ilike('google_email', email)
    .maybeSingle();
  ensure(data, error, 'load staff by email');
  return data ? normalizeStaff(camelize<StaffProfile>(data)) : null;
}

export async function saveStaff(staff: StaffProfile): Promise<void> {
  await upsertRow('staff', staff, 'id');
}

export async function updateStaff(id: string, patch: Partial<StaffProfile>): Promise<void> {
  await updateRowById('staff', id, patch);
}

export async function listSalaryHistory(staffId: string): Promise<SalaryHistoryEntry[]> {
  const rows = await fetchWhere<SalaryHistoryEntry>('salary_history', 'staff_id', staffId);
  return rows.map((r) => ({ ...r, monthlySalary: num(r.monthlySalary, 0) }));
}

export async function addSalaryHistory(entry: SalaryHistoryEntry): Promise<void> {
  await upsertRow('salary_history', entry, 'id');
}

// ---------------------------------------------------------------------------
// Payroll periods & records
// ---------------------------------------------------------------------------

export async function listPayrollPeriods(): Promise<PayrollPeriod[]> {
  const rows = await fetchAll<PayrollPeriod>('payroll_periods', { column: 'id', ascending: false });
  return rows.map(normalizePeriod);
}

export async function getPayrollPeriod(id: string): Promise<PayrollPeriod | null> {
  const row = await fetchById<PayrollPeriod>('payroll_periods', id);
  return row ? normalizePeriod(row) : null;
}

export async function savePayrollPeriod(period: PayrollPeriod): Promise<void> {
  await upsertRow('payroll_periods', period, 'id');
}

export async function updatePayrollPeriod(
  id: string,
  patch: Partial<PayrollPeriod> | Record<string, unknown>
): Promise<void> {
  await updateRowById('payroll_periods', id, patch);
}

export async function listPayrollRecords(periodId: string): Promise<PayrollRecord[]> {
  const rows = await fetchWhere<PayrollRecord>('payroll_records', 'period_id', periodId);
  return rows.map(normalizeRecord);
}

export async function getPayrollRecord(periodId: string, staffId: string): Promise<PayrollRecord | null> {
  const { data, error } = await supabase
    .from('payroll_records')
    .select('*')
    .eq('period_id', periodId)
    .eq('staff_id', staffId)
    .maybeSingle();
  ensure(data, error, `load payroll record ${periodId}/${staffId}`);
  return data ? normalizeRecord(camelize<PayrollRecord>(data)) : null;
}

export async function savePayrollRecords(records: PayrollRecord[]): Promise<void> {
  if (records.length === 0) return;
  const { error } = await supabase
    .from('payroll_records')
    .upsert(records.map((record) => snakeize(normalizeRecord(record))) as never, {
      onConflict: 'period_id,staff_id',
    });
  ensure(null, error, 'save payroll records');
}

export async function updatePayrollRecord(
  periodId: string,
  staffId: string,
  patch: Partial<PayrollRecord>
): Promise<void> {
  await updateRows('payroll_records', patch, { period_id: periodId, staff_id: staffId });
}

export async function saveSalarySlip(slip: {
  slipNumber: string;
  periodId: string;
  staffId: string;
  employeeCode: string;
  fullName: string;
  version: number;
  netSalary: number;
  termsVersionId: string;
  generatedAt: string;
  isSuperseded: boolean;
}): Promise<void> {
  await upsertRow(
    'salary_slips',
    {
      id: slip.slipNumber,
      slipNumber: slip.slipNumber,
      periodId: slip.periodId,
      staffId: slip.staffId,
      employeeCode: slip.employeeCode,
      fullName: slip.fullName,
      version: slip.version,
      netSalary: slip.netSalary,
      netSalaryWords: amountToIndianWords(slip.netSalary),
      termsVersionId: slip.termsVersionId,
      generatedAt: slip.generatedAt,
      isSuperseded: slip.isSuperseded,
    },
    'id'
  );
}

// ---------------------------------------------------------------------------
// Email jobs
// ---------------------------------------------------------------------------

export async function listEmailJobs(): Promise<EmailJob[]> {
  return fetchAll<EmailJob>('email_jobs', { column: 'created_at', ascending: false });
}

export async function getEmailJob(id: string): Promise<EmailJob | null> {
  return fetchById<EmailJob>('email_jobs', id);
}

export async function findEmailJobByIdempotencyKey(key: string): Promise<EmailJob | null> {
  const { data, error } = await supabase
    .from('email_jobs')
    .select('*')
    .eq('idempotency_key', key)
    .maybeSingle();
  ensure(data, error, 'find email job');
  return data ? camelize<EmailJob>(data) : null;
}

export async function saveEmailJob(job: EmailJob): Promise<void> {
  await upsertRow('email_jobs', job, 'id');
}

export async function updateEmailJob(id: string, patch: Partial<EmailJob>): Promise<void> {
  await updateRowById('email_jobs', id, patch);
}

// ---------------------------------------------------------------------------
// Audit logs
// ---------------------------------------------------------------------------

export async function listAuditLogs(): Promise<AuditLogEntry[]> {
  return fetchAll<AuditLogEntry>('audit_logs', { column: 'timestamp', ascending: false });
}

export async function insertAuditLog(entry: Omit<AuditLogEntry, 'id'> & { id?: string }): Promise<void> {
  const { error } = await supabase.from('audit_logs').insert(snakeize(entry) as never);
  ensure(null, error, 'insert audit log');
}

// ---------------------------------------------------------------------------
// Terms versions
// ---------------------------------------------------------------------------

export async function listTerms(): Promise<TermsVersion[]> {
  return fetchAll<TermsVersion>('terms_versions', { column: 'version_number', ascending: false });
}

export async function getTerm(id: string): Promise<TermsVersion | null> {
  return fetchById<TermsVersion>('terms_versions', id);
}

export async function saveTerm(term: TermsVersion): Promise<void> {
  await upsertRow('terms_versions', term, 'id');
}

export async function updateTerm(id: string, patch: Partial<TermsVersion>): Promise<void> {
  await updateRowById('terms_versions', id, patch);
}

// ---------------------------------------------------------------------------
// Bank change requests
// ---------------------------------------------------------------------------

export async function listBankChangeRequests(staffId?: string): Promise<BankChangeRequest[]> {
  if (staffId) return fetchWhere<BankChangeRequest>('bank_change_requests', 'staff_id', staffId);
  return fetchAll<BankChangeRequest>('bank_change_requests', { column: 'submitted_at', ascending: false });
}

export async function saveBankChangeRequest(request: BankChangeRequest): Promise<void> {
  await upsertRow('bank_change_requests', request, 'id');
}

export async function updateBankChangeRequest(id: string, patch: Partial<BankChangeRequest>): Promise<void> {
  await updateRowById('bank_change_requests', id, patch);
}

// ---------------------------------------------------------------------------
// Leave requests
// ---------------------------------------------------------------------------

export async function listLeaveRequests(staffId?: string): Promise<LeaveRequest[]> {
  const rows = staffId
    ? await fetchWhere<LeaveRequest>('leave_requests', 'staff_id', staffId)
    : await fetchAll<LeaveRequest>('leave_requests', { column: 'created_at', ascending: false });
  return rows
    .map((r) => ({ ...r, days: num(r.days, 0) }))
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export async function applyLeave(input: {
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  reason: string;
  staffId?: string;
}): Promise<LeaveRequest> {
  const row = await callRpc<LeaveRequest>('apply_leave', {
    p_leave_type: input.leaveType,
    p_start_date: input.startDate,
    p_end_date: input.endDate,
    p_reason: input.reason,
    p_staff_id: input.staffId ?? null,
  });
  return { ...row, days: num(row.days, 0) };
}

export async function reviewLeave(
  id: string,
  decision: 'APPROVE' | 'REJECT',
  note?: string
): Promise<LeaveRequest> {
  const row = await callRpc<LeaveRequest>('review_leave', {
    p_request_id: id,
    p_decision: decision,
    p_note: note ?? null,
  });
  return { ...row, days: num(row.days, 0) };
}

export async function cancelLeave(id: string): Promise<LeaveRequest> {
  const row = await callRpc<LeaveRequest>('cancel_leave', { p_request_id: id });
  return { ...row, days: num(row.days, 0) };
}

// ---------------------------------------------------------------------------
// Resignation requests
// ---------------------------------------------------------------------------

export async function listResignationRequests(staffId?: string): Promise<ResignationRequest[]> {
  const rows = staffId
    ? await fetchWhere<ResignationRequest>('resignation_requests', 'staff_id', staffId)
    : await fetchAll<ResignationRequest>('resignation_requests', { column: 'submitted_at', ascending: false });
  return rows.sort((a, b) => (a.submittedAt < b.submittedAt ? 1 : -1));
}

export async function submitResignation(input: {
  lastWorkingDate: string;
  reason: string;
  staffId?: string;
}): Promise<ResignationRequest> {
  return callRpc<ResignationRequest>('submit_resignation', {
    p_last_working_date: input.lastWorkingDate,
    p_reason: input.reason,
    p_staff_id: input.staffId ?? null,
  });
}

export async function reviewResignation(
  id: string,
  decision: 'APPROVE' | 'REJECT',
  note?: string
): Promise<ResignationRequest> {
  return callRpc<ResignationRequest>('review_resignation', {
    p_request_id: id,
    p_decision: decision,
    p_note: note ?? null,
  });
}

export async function withdrawResignation(id: string): Promise<ResignationRequest> {
  return callRpc<ResignationRequest>('withdraw_resignation', { p_request_id: id });
}

export async function reactivateStaff(
  staffId: string,
  rejoinedDate: string,
  note?: string
): Promise<StaffProfile> {
  const row = await callRpc<StaffProfile>('reactivate_staff', {
    p_staff_id: staffId,
    p_rejoined_date: rejoinedDate,
    p_note: note ?? null,
  });
  return normalizeStaff(row);
}

// ---------------------------------------------------------------------------
// Profiles
// ---------------------------------------------------------------------------

export async function getMyRole(): Promise<UserProfile['role'] | null> {
  const { data, error } = await supabase.rpc('my_role');
  if (error) return null;
  return (data as UserProfile['role']) ?? null;
}

export async function getProfile(uid: string): Promise<UserProfile | null> {
  const row = await fetchById<Record<string, unknown>>('profiles', uid);
  if (!row) return null;
  return {
    uid: String(row.id ?? uid),
    email: String(row.email ?? ''),
    displayName: String(row.displayName ?? ''),
    photoURL: (row.photoURL as string | undefined) ?? undefined,
    role: (row.role as UserProfile['role']) ?? 'STAFF',
    staffId: (row.staffId as string | undefined) ?? undefined,
    isActive: Boolean(row.isActive ?? true),
    createdAt: String(row.createdAt ?? ''),
    lastLoginAt: String(row.lastLoginAt ?? ''),
  };
}

export async function upsertProfile(profile: UserProfile): Promise<void> {
  await upsertRow(
    'profiles',
    {
      id: profile.uid,
      email: profile.email,
      display_name: profile.displayName,
      photo_url: profile.photoURL ?? null,
      role: profile.role,
      staff_id: profile.staffId ?? null,
      is_active: profile.isActive,
      last_login_at: profile.lastLoginAt,
    },
    'id'
  );
}

// ---------- Payroll Reopen, Rate History, Leave Edit & User Roles ----------

export async function reopenPayrollPeriod(periodId: string, reason: string): Promise<PayrollPeriod> {
  const { data, error } = await supabase.rpc('reopen_payroll_period', {
    p_period_id: periodId,
    p_reason: reason,
  });
  if (error) throw new Error(error.message);
  return normalizePeriod(camelize<PayrollPeriod>(data));
}

export async function updateLeaveRecord(input: {
  requestId: string;
  leaveType: 'CL' | 'EL' | 'LWP';
  startDate: string;
  endDate: string;
  reason: string;
  status?: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
}): Promise<LeaveRequest> {
  const { data, error } = await supabase.rpc('update_leave_record', {
    p_request_id: input.requestId,
    p_leave_type: input.leaveType,
    p_start_date: input.startDate,
    p_end_date: input.endDate,
    p_reason: input.reason,
    p_status: input.status ?? null,
  });
  if (error) throw new Error(error.message);
  return camelize<LeaveRequest>(data);
}

export async function listPayrollRateHistory(): Promise<PayrollRateHistoryEntry[]> {
  const { data, error } = await supabase
    .from('payroll_rate_history')
    .select('*')
    .order('updated_at', { ascending: false })
    .limit(100);
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => camelize<PayrollRateHistoryEntry>(row));
}

export async function insertPayrollRateHistory(
  entries: Array<Omit<PayrollRateHistoryEntry, 'id' | 'updatedAt'>>
): Promise<void> {
  if (entries.length === 0) return;
  const rows = entries.map((entry) => ({
    setting_key: entry.settingKey,
    previous_value: entry.previousValue ?? null,
    new_value: entry.newValue ?? null,
    updated_by: entry.updatedBy,
    effective_period_id: entry.effectivePeriodId ?? null,
  }));
  const { error } = await supabase.from('payroll_rate_history').insert(rows);
  if (error) throw new Error(error.message);
}

export async function listUserRoles(): Promise<UserRoleEntry[]> {
  const { data, error } = await supabase
    .from('user_roles')
    .select('*')
    .order('role', { ascending: true })
    .order('email', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => camelize<UserRoleEntry>(row));
}

export async function upsertUserRole(entry: {
  email: string;
  role: 'SUPER_ADMIN' | 'HR';
  grantedBy?: string;
}): Promise<void> {
  await upsertRow(
    'user_roles',
    {
      email: entry.email.trim().toLowerCase(),
      role: entry.role,
      granted_by: entry.grantedBy ?? null,
    },
    'email'
  );
}

export async function deleteUserRole(email: string): Promise<void> {
  const { error } = await supabase
    .from('user_roles')
    .delete()
    .eq('email', email.trim().toLowerCase());
  if (error) throw new Error(error.message);
}
