/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { STAFF_DEPARTMENTS } from '../types';
import type {
  ActiveColleague,
  AttendanceDailyRecord,
  AttendancePunch,
  AttendancePunchType,
  AuditLogEntry,
  BankAccountType,
  BankChangeRequest,
  CompanySettings,
  DocumentType,
  EmailJob,
  ExpenseClaim,
  ExpenseClaimType,
  LeaveCalendarEntry,
  LeaveCancellation,
  LeaveDuration,
  LeaveHandover,
  LeaveHandoverInput,
  LeaveRequest,
  LeaveType,
  MonthlyAttendanceSummaryRow,
  Notification,
  NotificationEntityType,
  NotificationType,
  PayrollPeriod,
  PayrollRateHistoryEntry,
  PayrollRecord,
  PayrollRuleConfig,
  PointCategory,
  PointsSummary,
  PointType,
  ResignationRequest,
  SalaryHistoryEntry,
  SalaryRevision,
  StaffCvData,
  StaffDocument,
  StaffFaceProfile,
  StaffPoint,
  StaffProfile,
  StaffTermsAcceptance,
  TermsVersion,
  UnavailableStaffEntry,
  UserProfile,
  UserRoleEntry,
  WorkTimeRosterResponse
} from '../types';
import {
  amountToIndianWords,
  calculatePayroll,
  DEFAULT_PAYROLL_RULES,
  FIRST_PAYROLL_PERIOD_ID,
} from './payrollCalculator';
import { summarizeStaffPoints } from './pointsCalculator';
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
    outstationNightStayRate: num(
      raw.outstationNightStayRate,
      DEFAULT_PAYROLL_RULES.outstationNightStayRate ?? 500
    ),
    holidayHourlyRate: num(raw.holidayHourlyRate, DEFAULT_PAYROLL_RULES.holidayHourlyRate),
  };
}

function normalizeStaff(raw: StaffProfile): StaffProfile {
  return {
    ...raw,
    monthlySalary: num(raw.monthlySalary, 0),
    breakMinutes: raw.breakMinutes !== undefined && raw.breakMinutes !== null ? num(raw.breakMinutes, 45) : 45,
    isOutsourced: Boolean(raw.isOutsourced),
    hourlyRate: raw.hourlyRate !== undefined && raw.hourlyRate !== null ? num(raw.hourlyRate, 0) : undefined,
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
    extraHoursClaim: num(raw.extraHoursClaim, 0),
    holidayWorkingDays: num(raw.holidayWorkingDays, 0),
    outdoorWorkingDays: num(raw.outdoorWorkingDays, 0),
    outstationNightStayDays: num(raw.outstationNightStayDays, 0),
    outdoorClaim: num(raw.outdoorClaim, 0),
    holidayWorkingHours: num(raw.holidayWorkingHours, 0),
    expenseClaimsTotal: num(raw.expenseClaimsTotal, 0),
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
    outstationNightStayPayment: num(raw.outstationNightStayPayment, 0),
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

export async function getConfiguredDepartments(): Promise<string[]> {
  try {
    const settings = await getCompanySettings();
    const list = settings?.departments;
    if (Array.isArray(list) && list.length > 0) {
      return list.map((d) => String(d).trim()).filter(Boolean);
    }
  } catch {
    // Fall back to default departments if settings are unavailable
  }
  return [...STAFF_DEPARTMENTS];
}

export async function saveConfiguredDepartments(
  departments: string[],
  updatedBy: string
): Promise<void> {
  const clean = Array.from(new Set(departments.map((d) => d.trim()).filter(Boolean)));
  const existing = await getCompanySettings();
  if (!existing) {
    throw new Error('Company settings record not found. Please initialize company settings first.');
  }
  await saveCompanySettings({
    ...existing,
    departments: clean,
    updatedBy,
    updatedAt: new Date().toISOString(),
  });
}

export async function renameStaffDepartment(oldDepartment: string, newDepartment: string): Promise<number> {
  const { data, error } = await supabase
    .from('staff')
    .update({ department: newDepartment, updated_at: new Date().toISOString() })
    .eq('department', oldDepartment)
    .select('id');
  ensure(data, error, `rename department ${oldDepartment} -> ${newDepartment}`);
  return Array.isArray(data) ? data.length : 0;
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
          extraHoursClaim: record.extraHoursClaim ?? 0,
          holidayWorkingDays: record.holidayWorkingDays,
          outdoorWorkingDays: record.outdoorWorkingDays,
          outstationNightStayDays: record.outstationNightStayDays ?? 0,
          outdoorClaim: record.outdoorClaim ?? 0,
          holidayWorkingHours: record.holidayWorkingHours,
          expenseClaimsTotal: record.expenseClaimsTotal ?? 0,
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
  const normalized = email.trim().toLowerCase();
  const query = supabase.from('staff').select('*');
  const { data, error } =
    normalized === 'deeepakbagada25@gmail.com'
      ? await query
          .or(`google_email.ilike.${normalized},and(google_email.ilike.dbagada910@gmail.com,personal_email.ilike.${normalized})`)
          .maybeSingle()
      : await query.ilike('google_email', normalized).maybeSingle();
  ensure(data, error, 'load staff by email');
  return data ? normalizeStaff(camelize<StaffProfile>(data)) : null;
}

export async function saveStaff(staff: StaffProfile): Promise<void> {
  await upsertRow('staff', staff, 'id');
}

export async function updateStaff(id: string, patch: Partial<StaffProfile>): Promise<void> {
  await updateRowById('staff', id, patch);
}

export async function setStaffOutsourcing(input: {
  staffId: string;
  isOutsourced: boolean;
  hourlyRate?: number | null;
  notes?: string | null;
}): Promise<StaffProfile> {
  const row = await callRpc<StaffProfile>('set_staff_outsourcing', {
    p_staff_id: input.staffId,
    p_is_outsourced: input.isOutsourced,
    p_hourly_rate: input.hourlyRate ?? null,
    p_notes: input.notes ?? null,
  });
  return normalizeStaff(row);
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
  return rows.map(normalizePeriod).filter((p) => p.id >= FIRST_PAYROLL_PERIOD_ID);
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

export interface ActivePayrollExportRow {
  staffId: string;
  employeeCode: string;
  fullName: string;
  department: string;
  designation: string;
  accountHolderName: string;
  bankName: string;
  accountNumberMasked: string;
  ifsc: string;
  mobile: string;
  email: string;
  monthlySalary: number;
  payrollDays: number;
  lwpDays: number;
  clDays: number;
  elCount: number;
  lateCount: number;
  extraBreakHours: number;
  earlyLeaveHours: number;
  extraPayment: number;
  extraHours: number;
  extraHoursClaim: number;
  holidayWorkingDays: number;
  holidayWorkingHours: number;
  outdoorWorkingDays: number;
  outstationNightStayDays: number;
  outdoorClaim: number;
  expenseClaimsTotal: number;
  grossAdditions: number;
  totalDeductions: number;
  netSalary: number;
  remarks: string;
}

/**
 * Fetches active-only payroll export rows directly from Postgres (status = 'Active',
 * deduplicated by staff_id). Bank account fields are restricted to SUPER_ADMIN server-side.
 */
export async function getActivePayrollExport(periodId: string): Promise<ActivePayrollExportRow[]> {
  const { data, error } = await supabase.rpc('get_active_payroll_export', {
    p_period_id: periodId,
  });
  if (error) throw new Error(error.message);
  const rows = ((data ?? []) as Record<string, unknown>[]).map((row) =>
    camelize<ActivePayrollExportRow>(row)
  );
  return rows
    .map((r: ActivePayrollExportRow) => ({
      ...r,
      monthlySalary: num(r.monthlySalary),
      payrollDays: num(r.payrollDays) || 30,
      lwpDays: num(r.lwpDays),
      clDays: num(r.clDays),
      elCount: num(r.elCount),
      lateCount: num(r.lateCount),
      extraBreakHours: num(r.extraBreakHours),
      earlyLeaveHours: num(r.earlyLeaveHours),
      extraPayment: num(r.extraPayment),
      extraHours: num(r.extraHours),
      extraHoursClaim: num(r.extraHoursClaim),
      holidayWorkingDays: num(r.holidayWorkingDays),
      holidayWorkingHours: num(r.holidayWorkingHours),
      outdoorWorkingDays: num(r.outdoorWorkingDays),
      outstationNightStayDays: num(r.outstationNightStayDays),
      outdoorClaim: num(r.outdoorClaim),
      expenseClaimsTotal: num(r.expenseClaimsTotal),
      grossAdditions: num(r.grossAdditions),
      totalDeductions: num(r.totalDeductions),
      netSalary: num(r.netSalary),
    }))
    .sort((a, b) => a.employeeCode.localeCompare(b.employeeCode));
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

export async function getLatestPublishedTerms(): Promise<TermsVersion | null> {
  const { data, error } = await supabase
    .from('terms_versions')
    .select('*')
    .eq('status', 'Published')
    .order('published_at', { ascending: false, nullsFirst: false })
    .order('version_number', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? camelize<TermsVersion>(data) : null;
}

export async function getMyTermsAcceptance(
  staffId: string,
  termsVersionId: string
): Promise<StaffTermsAcceptance | null> {
  const { data, error } = await supabase
    .from('staff_terms_acceptances')
    .select('*')
    .eq('staff_id', staffId)
    .eq('terms_version_id', termsVersionId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? camelize<StaffTermsAcceptance>(data) : null;
}

export async function listStaffTermsAcceptances(
  termsVersionId?: string
): Promise<StaffTermsAcceptance[]> {
  if (termsVersionId) {
    return fetchWhere<StaffTermsAcceptance>('staff_terms_acceptances', 'terms_version_id', termsVersionId);
  }
  return fetchAll<StaffTermsAcceptance>('staff_terms_acceptances', {
    column: 'accepted_at',
    ascending: false,
  });
}

export async function acceptTermsVersion(input: {
  staffId: string;
  termsVersionId: string;
  versionNumber: string;
}): Promise<StaffTermsAcceptance> {
  const userAgent = typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 300) : null;
  return callRpc<StaffTermsAcceptance>('accept_terms_version', {
    p_terms_version_id: input.termsVersionId,
    p_version_number: input.versionNumber,
    p_user_agent: userAgent,
  });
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

async function getAuthBearerToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

async function dispatchNotificationEmails(
  _entityType: NotificationEntityType,
  _entityId?: string | null,
  _sinceSeconds: number = 120
): Promise<void> {
  // Email notifications are disabled; in-app and push notifications remain active.
}

export async function submitBankChangeRequest(input: {
  accountHolderName: string;
  bankName: string;
  accountNumberMasked: string;
  ifsc: string;
  branchName?: string;
  accountType: BankAccountType;
  upiId?: string;
}): Promise<BankChangeRequest> {
  const row = await callRpc<BankChangeRequest>('submit_bank_change_request', {
    p_account_holder_name: input.accountHolderName,
    p_bank_name: input.bankName,
    p_account_number_masked: input.accountNumberMasked,
    p_ifsc: input.ifsc,
    p_branch_name: input.branchName || 'Main Branch',
    p_account_type: input.accountType,
    p_upi_id: input.upiId || null,
  });
  void dispatchNotificationEmails('STAFF', row.staffId);
  return row;
}

export async function reviewBankChangeRequest(
  requestId: string,
  decision: 'APPROVE' | 'REJECT',
  rejectionReason?: string
): Promise<BankChangeRequest> {
  const row = await callRpc<BankChangeRequest>('review_bank_change_request', {
    p_request_id: requestId,
    p_decision: decision,
    p_rejection_reason: rejectionReason || null,
  });
  void dispatchNotificationEmails('STAFF', row.staffId);
  return row;
}

export async function updateMyBankDetails(input: {
  accountHolderName: string;
  bankName: string;
  accountNumberMasked: string;
  ifsc: string;
  branchName?: string;
  accountType: BankAccountType;
}): Promise<void> {
  const { error } = await supabase.rpc('update_my_bank_details', {
    p_account_holder_name: input.accountHolderName,
    p_bank_name: input.bankName,
    p_account_number_masked: input.accountNumberMasked,
    p_ifsc: input.ifsc,
    p_branch_name: input.branchName || 'Main Branch',
    p_account_type: input.accountType,
  });
  if (error) {
    throw new Error(error.message || 'Failed to update bank details.');
  }
}

export async function clearMyBankDetails(): Promise<void> {
  await callRpc<void>('clear_my_bank_details', {});
}

export async function clearStaffBankDetails(staffId: string): Promise<void> {
  await updateRowById('staff', staffId, {
    bankName: null,
    accountHolderName: null,
    accountNumberMasked: null,
    ifsc: null,
    branchName: null,
    accountType: null,
    bankVerificationStatus: 'Pending',
    verifiedBy: null,
    verifiedAt: null,
    rejectionReason: null,
    updatedAt: new Date().toISOString(),
  });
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

export async function listActiveColleagues(): Promise<ActiveColleague[]> {
  const { data, error } = await supabase.rpc('list_active_colleagues');
  ensure(data, error, 'list active colleagues');
  return Array.isArray(data) ? camelize<ActiveColleague[]>(data) : [];
}

export async function listLeaveHandovers(leaveRequestIds?: string[]): Promise<LeaveHandover[]> {
  let query = supabase
    .from('leave_handovers')
    .select('*')
    .order('created_at', { ascending: false });
  if (leaveRequestIds && leaveRequestIds.length > 0) {
    query = query.in('leave_request_id', leaveRequestIds);
  }
  const { data, error } = await query;
  ensure(data, error, 'list leave handovers');
  return Array.isArray(data) ? camelize<LeaveHandover[]>(data) : [];
}

export async function listMyAssignedHandovers(assigneeStaffId: string): Promise<LeaveHandover[]> {
  const rows = await fetchWhere<LeaveHandover>('leave_handovers', 'assignee_staff_id', assigneeStaffId);
  return rows.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export async function updateLeaveHandoverStatus(
  handoverId: string,
  status: 'ACKNOWLEDGED' | 'COMPLETED'
): Promise<LeaveHandover> {
  const row = await callRpc<LeaveHandover>('acknowledge_leave_handover', {
    p_handover_id: handoverId,
    p_status: status,
  });
  void dispatchNotificationEmails('LEAVE', row.leaveRequestId);
  return row;
}

export async function dispatchLeaveHandoverReminders(): Promise<number> {
  const count = await callRpc<number>('dispatch_leave_handover_reminders', {});
  if (count > 0) {
    await dispatchNotificationEmails('LEAVE', null, 180);
  }
  return count;
}

export async function applyLeave(input: {
  leaveType: LeaveType;
  leaveDuration?: LeaveDuration;
  leaveHours?: number;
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
    p_leave_duration: input.leaveDuration ?? 'FULL_DAY',
    p_handovers: [],
    p_leave_hours: input.leaveDuration === 'HOURLY' ? (input.leaveHours ?? 1) : null,
  });
  void dispatchNotificationEmails('LEAVE', row.id);
  return {
    ...row,
    days: num(row.days, 0),
    leaveHours: row.leaveHours != null ? num(row.leaveHours, 0) : undefined,
  };
}

/**
 * Atomically submits one or more auto-split leave segments inside a single
 * Postgres transaction (all segments succeed or all roll back together).
 */
export async function applyLeaveSegments(input: {
  segments: Array<{
    leaveType: LeaveType;
    leaveDuration?: LeaveDuration;
    leaveHours?: number;
    startDate: string;
    endDate: string;
    reason: string;
  }>;
  staffId?: string;
}): Promise<LeaveRequest[]> {
  const { data, error } = await supabase.rpc('apply_leave_segments', {
    p_segments: input.segments.map((seg) => ({
      leave_type: seg.leaveType,
      leave_duration: seg.leaveDuration ?? 'FULL_DAY',
      leave_hours: seg.leaveDuration === 'HOURLY' ? (seg.leaveHours ?? 1) : null,
      start_date: seg.startDate,
      end_date: seg.endDate,
      reason: seg.reason,
    })),
    p_staff_id: input.staffId ?? null,
    p_handovers: [],
  });
  if (error) throw new Error(error.message);
  const rows = ((data ?? []) as Record<string, unknown>[]).map((row) =>
    camelize<LeaveRequest>(row)
  );
  rows.forEach((row) => void dispatchNotificationEmails('LEAVE', row.id));
  return rows.map((row) => ({
    ...row,
    days: num(row.days, 0),
    leaveHours: row.leaveHours != null ? num(row.leaveHours, 0) : undefined,
  }));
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
  void dispatchNotificationEmails('LEAVE', row.id);
  return { ...row, days: num(row.days, 0) };
}

export async function cancelLeave(id: string): Promise<LeaveRequest> {
  const row = await callRpc<LeaveRequest>('cancel_leave', { p_request_id: id });
  void dispatchNotificationEmails('LEAVE', row.id);
  return { ...row, days: num(row.days, 0) };
}

export async function resendPendingLeaveNotifications(): Promise<number> {
  const count = await callRpc<number>('resend_pending_leave_notifications', {});
  if (count > 0) {
    await dispatchNotificationEmails('LEAVE', null, 180);
  }
  return count;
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
  letterDocumentId?: string;
}): Promise<ResignationRequest> {
  const row = await callRpc<ResignationRequest>('submit_resignation', {
    p_last_working_date: input.lastWorkingDate,
    p_reason: input.reason,
    p_staff_id: input.staffId ?? null,
    p_letter_document_id: input.letterDocumentId ?? null,
  });
  void dispatchNotificationEmails('RESIGNATION', row.id);
  return row;
}

export async function reviewResignation(
  id: string,
  decision: 'APPROVE' | 'REJECT',
  note?: string,
  lwd?: string,
  lwdReason?: string
): Promise<ResignationRequest> {
  const row = await callRpc<ResignationRequest>('review_resignation', {
    p_request_id: id,
    p_decision: decision,
    p_note: note ?? null,
    p_lwd: lwd ?? null,
    p_lwd_reason: lwdReason ?? null,
  });
  void dispatchNotificationEmails('RESIGNATION', row.id);
  return row;
}

export async function extendExitDocsWindow(
  resignationId: string,
  extraDays: number,
  reason: string
): Promise<ResignationRequest> {
  return callRpc<ResignationRequest>('extend_exit_docs_window', {
    p_resignation_id: resignationId,
    p_extra_days: extraDays,
    p_reason: reason,
  });
}

export interface MyExitAccessStatus {
  hasStaff: boolean;
  staffId?: string;
  status?: StaffProfile['status'];
  isPostExit: boolean;
  inExitWindow: boolean;
  canLogin: boolean;
  exitDocsExpiresAt?: string | null;
  reason: string;
}

export async function getMyExitAccessStatus(): Promise<MyExitAccessStatus> {
  const { data, error } = await supabase.rpc('get_my_exit_access_status');
  if (error) throw new Error(error.message);
  return data as MyExitAccessStatus;
}

export async function finalizeExpiredExits(): Promise<{
  deactivatedCount: number;
  deactivatedStaffIds: string[];
}> {
  const { data, error } = await supabase.rpc('finalize_expired_exits');
  if (error) throw new Error(error.message);
  return (data ?? { deactivatedCount: 0, deactivatedStaffIds: [] }) as {
    deactivatedCount: number;
    deactivatedStaffIds: string[];
  };
}

export async function listRejoinRequests(staffId?: string): Promise<import('../types').RejoinRequest[]> {
  let query = supabase
    .from('rejoin_requests')
    .select('*')
    .order('created_at', { ascending: false });
  if (staffId) query = query.eq('staff_id', staffId);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => camelize<import('../types').RejoinRequest>(row));
}

export async function submitRejoinRequest(
  requestedJoinDate: string,
  reason: string
): Promise<import('../types').RejoinRequest> {
  return callRpc<import('../types').RejoinRequest>('submit_rejoin_request', {
    p_requested_join_date: requestedJoinDate,
    p_reason: reason,
  });
}

export async function reviewRejoinRequest(
  id: string,
  decision: 'APPROVE' | 'REJECT',
  note?: string,
  joinDate?: string
): Promise<import('../types').RejoinRequest> {
  return callRpc<import('../types').RejoinRequest>('review_rejoin_request', {
    p_request_id: id,
    p_decision: decision,
    p_note: note ?? null,
    p_join_date: joinDate ?? null,
  });
}

export async function listResignationRevokes(
  staffId?: string
): Promise<import('../types').ResignationRevoke[]> {
  let query = supabase
    .from('resignation_revokes')
    .select('*')
    .order('created_at', { ascending: false });
  if (staffId) query = query.eq('staff_id', staffId);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => camelize<import('../types').ResignationRevoke>(row));
}

export async function requestResignationRevoke(
  resignationId: string,
  reason: string
): Promise<import('../types').ResignationRevoke> {
  const row = await callRpc<import('../types').ResignationRevoke>('request_resignation_revoke', {
    p_resignation_id: resignationId,
    p_reason: reason,
  });
  void dispatchNotificationEmails('RESIGNATION', row.resignationId);
  return row;
}

export async function reviewResignationRevoke(
  revokeId: string,
  decision: 'APPROVE' | 'REJECT',
  note?: string
): Promise<import('../types').ResignationRevoke> {
  const row = await callRpc<import('../types').ResignationRevoke>('review_resignation_revoke', {
    p_revoke_id: revokeId,
    p_decision: decision,
    p_note: note ?? null,
  });
  void dispatchNotificationEmails('RESIGNATION', row.resignationId);
  return row;
}

export async function withdrawResignationRevoke(
  revokeId: string
): Promise<import('../types').ResignationRevoke> {
  return callRpc<import('../types').ResignationRevoke>('withdraw_resignation_revoke', {
    p_revoke_id: revokeId,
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

function mapProfileRow(row: Record<string, unknown>, fallbackUid = ''): UserProfile {
  return {
    uid: String(row.id ?? fallbackUid),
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

export async function getProfile(uid: string): Promise<UserProfile | null> {
  const row = await fetchById<Record<string, unknown>>('profiles', uid);
  if (!row) return null;
  return mapProfileRow(row, uid);
}

export async function listProfiles(): Promise<UserProfile[]> {
  const rows = await fetchAll<Record<string, unknown>>('profiles', {
    column: 'last_login_at',
    ascending: false,
  });
  return rows.map((row) => mapProfileRow(row));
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
  status?: 'PENDING' | 'HR_APPROVED' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
  leaveDuration?: LeaveDuration;
  leaveHours?: number;
  note?: string;
}): Promise<LeaveRequest> {
  const row = await callRpc<LeaveRequest>('update_leave_record', {
    p_request_id: input.requestId,
    p_leave_type: input.leaveType,
    p_start_date: input.startDate,
    p_end_date: input.endDate,
    p_reason: input.reason,
    p_status: input.status ?? null,
    p_leave_duration: input.leaveDuration ?? null,
    p_leave_hours: input.leaveDuration === 'HOURLY' ? (input.leaveHours ?? null) : null,
    p_note: input.note?.trim() || null,
  });
  void dispatchNotificationEmails('LEAVE', row.id);
  return { ...row, days: num(row.days, 0) };
}

function normalizeCancellation(row: LeaveCancellation): LeaveCancellation {
  return {
    ...row,
    cancelDays: num(row.cancelDays, 0),
    cancelHours: row.cancelHours != null ? num(row.cancelHours, 0) : undefined,
  };
}

export async function listLeaveCancellations(staffId?: string): Promise<LeaveCancellation[]> {
  const rows = staffId
    ? await fetchWhere<LeaveCancellation>('leave_cancellations', 'staff_id', staffId)
    : await fetchAll<LeaveCancellation>('leave_cancellations', { column: 'created_at', ascending: false });
  return rows
    .map(normalizeCancellation)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export async function applyLeaveCancellation(input: {
  leaveRequestId: string;
  cancelStartDate: string;
  cancelEndDate: string;
  reason: string;
}): Promise<LeaveCancellation> {
  const row = await callRpc<LeaveCancellation>('apply_leave_cancellation', {
    p_leave_request_id: input.leaveRequestId,
    p_cancel_start_date: input.cancelStartDate,
    p_cancel_end_date: input.cancelEndDate,
    p_reason: input.reason,
  });
  void dispatchNotificationEmails('LEAVE', row.leaveRequestId);
  return normalizeCancellation(row);
}

export async function reviewLeaveCancellation(
  id: string,
  decision: 'APPROVE' | 'REJECT',
  note?: string
): Promise<LeaveCancellation> {
  const row = await callRpc<LeaveCancellation>('review_leave_cancellation', {
    p_cancellation_id: id,
    p_decision: decision,
    p_note: note ?? null,
  });
  void dispatchNotificationEmails('LEAVE', row.leaveRequestId);
  return normalizeCancellation(row);
}

export async function withdrawLeaveCancellation(id: string): Promise<LeaveCancellation> {
  const row = await callRpc<LeaveCancellation>('withdraw_leave_cancellation', {
    p_cancellation_id: id,
  });
  return normalizeCancellation(row);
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
  role: 'SUPER_ADMIN' | 'HR' | 'WORKTIME';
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

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------

export async function listNotifications(limitCount: number = 50): Promise<Notification[]> {
  const { data, error } = await supabase
    .from('notifications')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limitCount);
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => camelize<Notification>(row));
}

export async function getUnreadNotificationCount(): Promise<number> {
  const { count, error } = await supabase
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .is('read_at', null);
  if (error) return 0;
  return count ?? 0;
}

export async function markNotificationRead(id: string): Promise<void> {
  const { error } = await supabase.rpc('mark_notification_read', { p_id: id });
  if (error) throw new Error(error.message);
}

export async function markAllNotificationsRead(): Promise<number> {
  const { data, error } = await supabase.rpc('mark_all_notifications_read');
  if (error) throw new Error(error.message);
  return num(data, 0);
}

export async function createNotification(input: {
  recipientUid: string;
  recipientEmail: string;
  actorUid?: string | null;
  actorEmail?: string | null;
  actorRole?: string | null;
  type: NotificationType;
  entityType: NotificationEntityType;
  entityId: string;
  title: string;
  message: string;
}): Promise<Notification> {
  return callRpc<Notification>('create_notification', {
    p_recipient_uid: input.recipientUid,
    p_recipient_email: input.recipientEmail,
    p_actor_uid: input.actorUid ?? null,
    p_actor_email: input.actorEmail ?? null,
    p_actor_role: input.actorRole ?? null,
    p_type: input.type,
    p_entity_type: input.entityType,
    p_entity_id: input.entityId,
    p_title: input.title,
    p_message: input.message,
  });
}

export async function notifyAllActiveUsers(input: {
  type: NotificationType;
  entityType: NotificationEntityType;
  entityId: string;
  title: string;
  message: string;
  includeActor?: boolean;
}): Promise<number> {
  const count = await callRpc<number>('notify_all_active_users', {
    p_type: input.type,
    p_entity_type: input.entityType,
    p_entity_id: input.entityId,
    p_title: input.title,
    p_message: input.message,
    p_include_actor: input.includeActor ?? true,
  });
  void dispatchNotificationEmails(input.entityType, input.entityId);
  return count;
}

// ---------------------------------------------------------------------------
// Staff Points
// ---------------------------------------------------------------------------

export async function listStaffPoints(staffId?: string, periodId?: string): Promise<StaffPoint[]> {
  let query = supabase
    .from('staff_points')
    .select('*')
    .order('created_at', { ascending: false });
  if (staffId) query = query.eq('staff_id', staffId);
  if (periodId) query = query.eq('period_id', periodId);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => {
    const c = camelize<StaffPoint>(row);
    return { ...c, points: num(c.points, 0) };
  });
}

export async function getStaffPointsSummary(staffId: string, periodId?: string): Promise<PointsSummary> {
  const rows = await listStaffPoints(staffId, periodId);
  return summarizeStaffPoints(rows);
}

export async function addManualPointAdjustment(input: {
  staffId: string;
  periodId: string;
  pointType: PointType;
  category?: PointCategory;
  points: number;
  reason: string;
}): Promise<StaffPoint> {
  const row = await callRpc<StaffPoint>('add_manual_point_adjustment', {
    p_staff_id: input.staffId,
    p_period_id: input.periodId,
    p_point_type: input.pointType,
    p_category: input.category ?? 'MANUAL_ADJUSTMENT',
    p_points: input.points,
    p_reason: input.reason,
  });
  void dispatchNotificationEmails('POINTS', row.id);
  return { ...row, points: num(row.points, 0) };
}

export async function calculateStaffPointsForPeriod(
  periodId: string,
  recalculate: boolean = false
): Promise<number> {
  const { data, error } = await supabase.rpc('calculate_staff_points_for_period', {
    p_period_id: periodId,
    p_recalculate: recalculate,
  });
  if (error) throw new Error(error.message);
  return num(data, 0);
}

// ---------------------------------------------------------------------------
// Salary Revisions
// ---------------------------------------------------------------------------

export async function listSalaryRevisions(staffId?: string): Promise<SalaryRevision[]> {
  let query = supabase
    .from('salary_revisions')
    .select('*')
    .order('created_at', { ascending: false });
  if (staffId) query = query.eq('staff_id', staffId);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => {
    const c = camelize<SalaryRevision>(row);
    return {
      ...c,
      currentSalary: num(c.currentSalary, 0),
      proposedSalary: num(c.proposedSalary, 0),
    };
  });
}

export async function submitSalaryRevision(input: {
  staffId: string;
  proposedSalary: number;
  effectiveFrom: string;
  reason: string;
}): Promise<SalaryRevision> {
  const row = await callRpc<SalaryRevision>('submit_salary_revision', {
    p_staff_id: input.staffId,
    p_proposed_salary: input.proposedSalary,
    p_effective_from: input.effectiveFrom,
    p_reason: input.reason,
  });
  void dispatchNotificationEmails('PAYROLL', row.id);
  return {
    ...row,
    currentSalary: num(row.currentSalary, 0),
    proposedSalary: num(row.proposedSalary, 0),
  };
}

export async function reviewSalaryRevision(
  id: string,
  decision: 'APPROVE' | 'REJECT',
  note?: string
): Promise<SalaryRevision> {
  const row = await callRpc<SalaryRevision>('review_salary_revision', {
    p_revision_id: id,
    p_decision: decision,
    p_note: note ?? null,
  });
  void dispatchNotificationEmails('PAYROLL', row.id);
  return {
    ...row,
    currentSalary: num(row.currentSalary, 0),
    proposedSalary: num(row.proposedSalary, 0),
  };
}

// ---------------------------------------------------------------------------
// Staff Documents (Supabase Storage + staff_documents table)
// ---------------------------------------------------------------------------

const STAFF_DOCUMENTS_BUCKET = 'staff-documents';

export async function listStaffDocuments(
  staffId: string,
  documentType?: DocumentType
): Promise<StaffDocument[]> {
  let query = supabase
    .from('staff_documents')
    .select('*')
    .eq('staff_id', staffId)
    .order('uploaded_at', { ascending: false });
  if (documentType) query = query.eq('document_type', documentType);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => {
    const c = camelize<StaffDocument>(row);
    return { ...c, fileSize: num(c.fileSize, 0) };
  });
}

export async function listAllStaffDocumentsByTypes(
  documentTypes: DocumentType[]
): Promise<StaffDocument[]> {
  if (documentTypes.length === 0) return [];
  const { data, error } = await supabase
    .from('staff_documents')
    .select('*')
    .in('document_type', documentTypes)
    .order('uploaded_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => {
    const c = camelize<StaffDocument>(row);
    return { ...c, fileSize: num(c.fileSize, 0) };
  });
}

export async function getStaffDocumentById(id: string): Promise<StaffDocument | null> {
  const row = await fetchById<StaffDocument>('staff_documents', id);
  if (!row) return null;
  return { ...row, fileSize: num(row.fileSize, 0) };
}

export async function uploadStaffDocument(input: {
  staffId: string;
  file: File;
  documentType: DocumentType;
  uploadedBy: string;
  description?: string;
  visibleFrom?: string;
  expiresAt?: string;
}): Promise<StaffDocument> {
  const safeName = input.file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const filePath = `${input.staffId}/${input.documentType}/${Date.now()}_${safeName}`;

  const { error: uploadError } = await supabase.storage
    .from(STAFF_DOCUMENTS_BUCKET)
    .upload(filePath, input.file, {
      cacheControl: '3600',
      upsert: false,
      contentType: input.file.type || 'application/octet-stream',
    });
  if (uploadError) throw new Error(uploadError.message);

  const { data, error: insertError } = await supabase
    .from('staff_documents')
    .insert({
      staff_id: input.staffId,
      document_type: input.documentType,
      file_name: input.file.name,
      file_path: filePath,
      file_size: input.file.size,
      mime_type: input.file.type || 'application/octet-stream',
      uploaded_by: input.uploadedBy,
      description: input.description ?? null,
      visible_from: input.visibleFrom ?? null,
      expires_at: input.expiresAt ?? null,
    })
    .select('*')
    .single();

  if (insertError) {
    await supabase.storage.from(STAFF_DOCUMENTS_BUCKET).remove([filePath]);
    throw new Error(insertError.message);
  }

  const doc = camelize<StaffDocument>(data);
  return { ...doc, fileSize: num(doc.fileSize, 0) };
}

export async function deleteStaffDocument(doc: Pick<StaffDocument, 'id' | 'filePath'>): Promise<void> {
  const { error: dbError } = await supabase.from('staff_documents').delete().eq('id', doc.id);
  if (dbError) throw new Error(dbError.message);
  await supabase.storage.from(STAFF_DOCUMENTS_BUCKET).remove([doc.filePath]);
}

export async function getDocumentSignedUrl(filePath: string, expiresInSeconds: number = 300): Promise<string> {
  const { data, error } = await supabase.storage
    .from(STAFF_DOCUMENTS_BUCKET)
    .createSignedUrl(filePath, expiresInSeconds);
  if (error || !data?.signedUrl) {
    throw new Error(error?.message ?? 'Could not generate signed URL.');
  }
  return data.signedUrl;
}

export async function downloadStaffDocumentBytes(filePath: string): Promise<ArrayBuffer> {
  const { data, error } = await supabase.storage
    .from(STAFF_DOCUMENTS_BUCKET)
    .download(filePath);
  if (error || !data) {
    throw new Error(error?.message ?? 'Could not download document file.');
  }
  return data.arrayBuffer();
}

export async function saveStaffCv(staffId: string, cvData: StaffCvData): Promise<StaffCvData> {
  const { data, error } = await supabase.rpc('save_staff_cv', {
    p_staff_id: staffId,
    p_cv_data: cvData,
  });
  if (error) throw new Error(error.message);
  return (data ?? cvData) as StaffCvData;
}

// ---------------------------------------------------------------------------
// Leave Calendar & Unavailable Staff
// ---------------------------------------------------------------------------

function mapLeaveCalendarEntry(row: unknown): LeaveCalendarEntry {
  const c = camelize<LeaveCalendarEntry & { leaveRequestId?: string }>(row);
  return {
    ...c,
    id: c.id || c.leaveRequestId || `${c.staffId ?? 'self'}-${c.startDate}-${c.leaveType}`,
    department: c.department ?? '',
    days: num(c.days, 0),
  };
}

export async function getTeamLeaveCalendarMonth(month: string): Promise<LeaveCalendarEntry[]> {
  const { data, error } = await supabase.rpc('get_team_leave_calendar_month', { p_month: month });
  if (error) throw new Error(error.message);
  return ((data as unknown[]) ?? []).map(mapLeaveCalendarEntry);
}

export async function getMyLeaveCalendarMonth(month: string): Promise<LeaveCalendarEntry[]> {
  const { data, error } = await supabase.rpc('get_my_leave_calendar_month', { p_month: month });
  if (error) throw new Error(error.message);
  return ((data as unknown[]) ?? []).map(mapLeaveCalendarEntry);
}

export async function getStaffUnavailableOnDate(isoDate: string): Promise<UnavailableStaffEntry[]> {
  const { data, error } = await supabase.rpc('get_staff_unavailable_on_date', { p_date: isoDate });
  if (error) throw new Error(error.message);
  return ((data as unknown[]) ?? []).map((row) => camelize<UnavailableStaffEntry>(row));
}

export async function getMyLeavesOnDate(isoDate: string): Promise<UnavailableStaffEntry[]> {
  const { data, error } = await supabase.rpc('get_my_leaves_on_date', { p_date: isoDate });
  if (error) throw new Error(error.message);
  return ((data as unknown[]) ?? []).map((row) => camelize<UnavailableStaffEntry>(row));
}

// ---------------------------------------------------------------------------
// Salary Slip Email Jobs
// ---------------------------------------------------------------------------

export async function sendSalarySlipEmail(input: {
  periodId: string;
  periodLabel: string;
  record: PayrollRecord;
  recipientEmail: string;
  companyName: string;
  defaultEmailTemplate?: string;
}): Promise<EmailJob> {
  const now = new Date().toISOString();
  const id = `EMAIL-${input.periodId}-${input.record.staffId}-v${input.record.slipVersion}-${Date.now()}`;
  const subject = `${input.companyName} — Salary Slip for ${input.periodLabel}`;
  const portalUrl = typeof window !== 'undefined' ? window.location.origin : 'https://portal.topclues.in';

  const html = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1e293b;max-width:600px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:10px;background:#ffffff;">
      <h2 style="color:#0f172a;margin-top:0;">${input.companyName}</h2>
      <p>Dear <strong>${input.record.fullName}</strong>,</p>
      <p>Your official salary slip for <strong>${input.periodLabel}</strong> is now available on the HR Portal.</p>
      <div style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;padding:16px;margin:18px 0;">
        <table style="width:100%;border-collapse:collapse;font-size:14px;">
          <tr><td style="padding:5px 0;color:#64748b;">Employee Code:</td><td style="padding:5px 0;font-weight:600;text-align:right;">${input.record.employeeCode}</td></tr>
          <tr><td style="padding:5px 0;color:#64748b;">Designation:</td><td style="padding:5px 0;font-weight:600;text-align:right;">${input.record.designation || '-'}</td></tr>
          <tr><td style="padding:5px 0;color:#64748b;">Pay Period:</td><td style="padding:5px 0;font-weight:600;text-align:right;">${input.periodLabel}</td></tr>
          <tr><td style="padding:5px 0;color:#64748b;">Net Payable:</td><td style="padding:5px 0;font-weight:700;text-align:right;">₹${Number(input.record.netSalary || 0).toLocaleString('en-IN')}</td></tr>
        </table>
      </div>
      <p style="text-align:center;margin:26px 0;">
        <a href="${portalUrl}" style="background:#0f172a;color:#ffffff;padding:12px 24px;text-decoration:none;border-radius:8px;font-weight:600;display:inline-block;">
          View Salary Slip in Portal
        </a>
      </p>
      <p style="font-size:12px;color:#64748b;margin-bottom:0;">Warm regards,<br/><strong>${input.companyName} Payroll Team</strong></p>
    </div>
  `.trim();

  let status: EmailJob['status'] = 'Sent';
  let providerMessageId: string | undefined;
  let errorMessage: string | undefined;

  try {
    const token = await getAuthBearerToken();
    const resp = await fetch('/api/send-email', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        mode: 'direct',
        to: input.recipientEmail,
        subject,
        html,
        text: `Dear ${input.record.fullName}, your salary slip for ${input.periodLabel} is available. Open ${portalUrl}`,
      }),
    });
    const respJson = (await resp.json().catch(() => ({}))) as { messageId?: string; error?: string };
    if (!resp.ok) {
      status = 'Failed';
      errorMessage = respJson.error || `Email API failed (${resp.status})`;
    } else {
      providerMessageId = respJson.messageId;
    }
  } catch (err) {
    status = 'Failed';
    errorMessage = err instanceof Error ? err.message : 'Failed to send via Brevo SMTP';
  }

  const job: EmailJob = {
    id,
    idempotencyKey: `${input.periodId}:${input.record.staffId}:v${input.record.slipVersion}`,
    periodId: input.periodId,
    staffId: input.record.staffId,
    slipVersion: input.record.slipVersion || 1,
    recipientEmail: input.recipientEmail,
    recipientName: input.record.fullName,
    subject,
    status,
    attempts: 1,
    lastAttemptAt: now,
    sentAt: status === 'Sent' ? now : undefined,
    providerMessageId,
    errorMessage,
    createdAt: now,
  };
  await saveEmailJob(job);
  await updatePayrollRecord(input.periodId, input.record.staffId, {
    emailStatus: status === 'Sent' ? 'Sent' : 'Failed',
  });
  if (status === 'Failed') {
    throw new Error(errorMessage || 'Failed to send salary slip email');
  }
  return job;
}

export async function sendBulkSalarySlipEmails(input: {
  periodId: string;
  periodLabel: string;
  records: PayrollRecord[];
  staffById: Record<string, StaffProfile>;
  companyName: string;
  defaultEmailTemplate?: string;
}): Promise<{ sent: number; failed: number }> {
  let sent = 0;
  let failed = 0;
  for (const record of input.records) {
    const staff = input.staffById[record.staffId];
    const recipientEmail = staff?.googleEmail || staff?.personalEmail;
    if (!recipientEmail) {
      failed++;
      continue;
    }
    try {
      await sendSalarySlipEmail({
        periodId: input.periodId,
        periodLabel: input.periodLabel,
        record,
        recipientEmail,
        companyName: input.companyName,
        defaultEmailTemplate: input.defaultEmailTemplate,
      });
      sent++;
    } catch {
      failed++;
    }
  }
  return { sent, failed };
}

// ---------------------------------------------------------------------------
// Expense Claims & Telecaller Incentives
// ---------------------------------------------------------------------------

export async function listExpenseClaims(staffId?: string): Promise<ExpenseClaim[]> {
  let query = supabase
    .from('expense_claims')
    .select('*')
    .order('expense_date', { ascending: false })
    .order('created_at', { ascending: false });
  if (staffId) query = query.eq('staff_id', staffId);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => {
    const c = camelize<ExpenseClaim>(row);
    return { ...c, amount: num(c.amount, 0) };
  });
}

export async function submitExpenseClaim(input: {
  claimType: ExpenseClaimType;
  expenseDate: string;
  amount: number;
  description: string;
  staffId?: string;
}): Promise<ExpenseClaim> {
  const row = await callRpc<ExpenseClaim>('submit_expense_claim', {
    p_claim_type: input.claimType,
    p_expense_date: input.expenseDate,
    p_amount: input.amount,
    p_description: input.description,
    p_staff_id: input.staffId ?? null,
  });
  void dispatchNotificationEmails('EXPENSE', row.id);
  return { ...row, amount: num(row.amount, 0) };
}

export async function reviewExpenseClaim(
  id: string,
  decision: 'APPROVE' | 'REJECT',
  note?: string
): Promise<ExpenseClaim> {
  const row = await callRpc<ExpenseClaim>('review_expense_claim', {
    p_claim_id: id,
    p_decision: decision,
    p_note: note ?? null,
  });
  void dispatchNotificationEmails('EXPENSE', row.id);
  return { ...row, amount: num(row.amount, 0) };
}

export async function updateExpenseClaim(input: {
  claimId: string;
  claimType: ExpenseClaimType;
  expenseDate: string;
  amount: number;
  description: string;
}): Promise<ExpenseClaim> {
  const row = await callRpc<ExpenseClaim>('update_expense_claim', {
    p_claim_id: input.claimId,
    p_claim_type: input.claimType,
    p_expense_date: input.expenseDate,
    p_amount: input.amount,
    p_description: input.description,
  });
  return { ...row, amount: num(row.amount, 0) };
}

export async function deleteExpenseClaim(claimId: string): Promise<void> {
  await callRpc<unknown>('delete_expense_claim', {
    p_claim_id: claimId,
  });
}

// ---------------------------------------------------------------------------
// Live Salary Tracker Data Loader
// ---------------------------------------------------------------------------

export async function uploadStaffProfilePhoto(staffId: string, file: File): Promise<string> {
  const ext = (file.name.split('.').pop() || 'jpg').replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'jpg';
  const filePath = `${staffId}/profile_${Date.now()}.${ext}`;
  const bucket = 'staff-photos';

  const { error: uploadError } = await supabase.storage
    .from(bucket)
    .upload(filePath, file, {
      cacheControl: '3600',
      upsert: true,
      contentType: file.type || 'image/jpeg',
    });
  if (uploadError) throw new Error(uploadError.message);

  const { data: urlData } = supabase.storage.from(bucket).getPublicUrl(filePath);
  const publicUrl = urlData.publicUrl;

  await callRpc<void>('update_staff_profile_photo', {
    p_staff_id: staffId,
    p_photo_url: publicUrl,
  });

  return publicUrl;
}

export async function getMyLiveSalaryData(staffId: string, periodId: string): Promise<{
  period: PayrollPeriod | null;
  record: PayrollRecord | null;
  leaveRequests: LeaveRequest[];
  expenseClaims: ExpenseClaim[];
  salaryHistory: SalaryHistoryEntry[];
  rules: PayrollRuleConfig;
}> {
  const [periods, record, leaveRequests, expenseClaims, salaryHistory, loadedRules] =
    await Promise.all([
      listPayrollPeriods().catch(() => [] as PayrollPeriod[]),
      getPayrollRecord(periodId, staffId).catch(() => null),
      listLeaveRequests(staffId).catch(() => [] as LeaveRequest[]),
      listExpenseClaims(staffId).catch(() => [] as ExpenseClaim[]),
      listSalaryHistory(staffId).catch(() => [] as SalaryHistoryEntry[]),
      getPayrollRules(DEFAULT_PAYROLL_RULES.id).catch(() => null),
    ]);

  return {
    period: periods.find((p: PayrollPeriod) => p.id === periodId) ?? null,
    record,
    leaveRequests,
    expenseClaims,
    salaryHistory,
    rules: loadedRules ?? DEFAULT_PAYROLL_RULES,
  };
}

// ---------------------------------------------------------------------------
// Topclues WorkTime — Face-Scan Attendance API
// ---------------------------------------------------------------------------

export async function getWorkTimeRoster(): Promise<WorkTimeRosterResponse> {
  const { data, error } = await supabase.rpc('worktime_get_active_roster');
  ensure(data, error, 'load WorkTime roster');
  return data as WorkTimeRosterResponse;
}

export async function uploadAttendanceSelfie(
  staffId: string,
  blob: Blob,
  kind: 'punch' | 'ref' = 'punch'
): Promise<string> {
  const dateFolder = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const filePath = `${dateFolder}/${staffId}/${kind}_${Date.now()}.jpg`;
  const { error } = await supabase.storage
    .from('attendance-selfies')
    .upload(filePath, blob, { contentType: 'image/jpeg', upsert: false });
  if (error) throw new Error(`Failed to upload selfie: ${error.message}`);
  return filePath;
}

export async function getAttendanceSelfieSignedUrl(filePath: string): Promise<string | null> {
  const { data, error } = await supabase.storage
    .from('attendance-selfies')
    .createSignedUrl(filePath, 300);
  if (error) return null;
  return data?.signedUrl || null;
}

export async function recordWorkTimePunch(input: {
  staffId: string;
  punchType: AttendancePunchType;
  faceMatchScore?: number;
  livenessScore?: number;
  selfiePath?: string;
  offlineQueuedAt?: string;
  note?: string;
}): Promise<{
  punch: AttendancePunch;
  daily: AttendanceDailyRecord;
  staffName: string;
  employeeCode: string;
}> {
  return callRpc('worktime_record_punch', {
    p_staff_id: input.staffId,
    p_punch_type: input.punchType,
    p_face_match_score: input.faceMatchScore ?? null,
    p_liveness_score: input.livenessScore ?? null,
    p_selfie_path: input.selfiePath ?? null,
    p_offline_queued_at: input.offlineQueuedAt ?? null,
    p_note: input.note ?? null,
  });
}

export async function verifyWorkTimePinAndPunch(input: {
  staffId: string;
  pin: string;
  punchType: AttendancePunchType;
  selfiePath?: string;
  offlineQueuedAt?: string;
  note?: string;
}): Promise<{
  punch: AttendancePunch;
  daily: AttendanceDailyRecord;
  staffName: string;
  employeeCode: string;
}> {
  return callRpc('worktime_verify_pin_and_punch', {
    p_staff_id: input.staffId,
    p_pin: input.pin,
    p_punch_type: input.punchType,
    p_selfie_path: input.selfiePath ?? null,
    p_offline_queued_at: input.offlineQueuedAt ?? null,
    p_note: input.note ?? null,
  });
}

export async function enrollStaffFaceProfile(input: {
  staffId: string;
  descriptors: number[][];
  referencePhotoPath?: string;
  pin?: string;
  consentAccepted?: boolean;
}): Promise<{ staffId: string; descriptorCount: number; hasPin: boolean }> {
  return callRpc('enroll_staff_face_profile', {
    p_staff_id: input.staffId,
    p_descriptors: input.descriptors,
    p_reference_photo_path: input.referencePhotoPath ?? null,
    p_pin: input.pin ?? null,
    p_consent_accepted: input.consentAccepted ?? true,
  });
}

export async function deleteStaffFaceProfile(staffId: string): Promise<void> {
  await callRpc<void>('delete_staff_face_profile', { p_staff_id: staffId });
}

export async function listStaffFaceProfiles(): Promise<StaffFaceProfile[]> {
  const { data, error } = await supabase
    .from('staff_face_profiles')
    .select('staff_id, reference_photo_path, worktime_pin_hash, consent_accepted_at, enrolled_by, enrolled_at, updated_at');
  ensure(data, error, 'load face profiles');
  return (data ?? []).map((row) => ({
    staffId: String(row.staff_id),
    descriptors: [],
    referencePhotoPath: row.reference_photo_path ? String(row.reference_photo_path) : undefined,
    hasPin: Boolean(row.worktime_pin_hash),
    consentAcceptedAt: row.consent_accepted_at ? String(row.consent_accepted_at) : undefined,
    enrolledBy: row.enrolled_by ? String(row.enrolled_by) : undefined,
    enrolledAt: String(row.enrolled_at),
    updatedAt: String(row.updated_at),
  }));
}

export async function listAttendanceDailyRecords(params: {
  workDate?: string;
  periodId?: string;
  staffId?: string;
}): Promise<AttendanceDailyRecord[]> {
  let query = supabase.from('attendance_daily_records').select('*');
  if (params.staffId) query = query.eq('staff_id', params.staffId);
  if (params.workDate) {
    query = query.eq('work_date', params.workDate);
  } else if (params.periodId) {
    const start = `${params.periodId}-01`;
    const [y, m] = params.periodId.split('-').map(Number);
    const lastDay = new Date(y, m, 0).getDate();
    const end = `${params.periodId}-${String(lastDay).padStart(2, '0')}`;
    query = query.gte('work_date', start).lte('work_date', end);
  }
  query = query.order('work_date', { ascending: false });
  const { data, error } = await query;
  ensure(data, error, 'load attendance daily records');
  return (data ?? []).map((row) => {
    const r = camelize<AttendanceDailyRecord>(row);
    return {
      ...r,
      totalBreakMinutes: num(r.totalBreakMinutes, 0),
      allowedBreakMinutes: num(r.allowedBreakMinutes, 45),
      extraBreakMinutes: num(r.extraBreakMinutes, 0),
      grossSpanMinutes: num(r.grossSpanMinutes, 0),
      netWorkingMinutes: num(r.netWorkingMinutes, 0),
      lateMinutes: num(r.lateMinutes, 0),
      earlyLeaveMinutes: num(r.earlyLeaveMinutes, 0),
      extraMinutes: num(r.extraMinutes, 0),
      flaggedCount: num(r.flaggedCount, 0),
    };
  });
}

export async function listAttendancePunches(params: {
  workDate?: string;
  staffId?: string;
  periodId?: string;
}): Promise<AttendancePunch[]> {
  let query = supabase.from('attendance_punches').select('*');
  if (params.staffId) query = query.eq('staff_id', params.staffId);
  if (params.workDate) {
    query = query.eq('work_date', params.workDate);
  } else if (params.periodId) {
    const start = `${params.periodId}-01`;
    const [y, m] = params.periodId.split('-').map(Number);
    const lastDay = new Date(y, m, 0).getDate();
    const end = `${params.periodId}-${String(lastDay).padStart(2, '0')}`;
    query = query.gte('work_date', start).lte('work_date', end);
  }
  query = query.order('punched_at', { ascending: true });
  const { data, error } = await query;
  ensure(data, error, 'load attendance punches');
  return (data ?? []).map((row) => camelize<AttendancePunch>(row));
}

export async function hrAdjustAttendancePunch(input: {
  staffId: string;
  workDate: string;
  punchType: AttendancePunchType;
  punchedAtIso: string;
  reason: string;
}): Promise<{ punch: AttendancePunch; daily: AttendanceDailyRecord }> {
  return callRpc('hr_adjust_attendance_punch', {
    p_staff_id: input.staffId,
    p_work_date: input.workDate,
    p_punch_type: input.punchType,
    p_punched_at: input.punchedAtIso,
    p_reason: input.reason,
  });
}

export async function getMonthlyAttendanceSummary(
  periodId: string
): Promise<MonthlyAttendanceSummaryRow[]> {
  const { data, error } = await supabase.rpc('get_monthly_attendance_summary', {
    p_period_id: periodId,
  });
  ensure(data, error, 'load monthly attendance summary');
  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => {
    const c = camelize<MonthlyAttendanceSummaryRow>(row);
    return {
      ...c,
      presentDays: num(c.presentDays, 0),
      lateCount: num(c.lateCount, 0),
      extraBreakHours: num(c.extraBreakHours, 0),
      earlyLeaveHours: num(c.earlyLeaveHours, 0),
      extraHours: num(c.extraHours, 0),
      totalWorkingHours: num(c.totalWorkingHours, 0),
      flaggedCount: num(c.flaggedCount, 0),
      missingPunchOutCount: num(c.missingPunchOutCount, 0),
    };
  });
}

export async function syncAttendanceToDraftPayroll(
  periodId: string,
  includeExtraHours: boolean = false
): Promise<{ periodId: string; updatedRecords: number }> {
  return callRpc('sync_attendance_to_draft_payroll', {
    p_period_id: periodId,
    p_include_extra_hours: includeExtraHours,
  });
}

export async function grantWorkTimeDeviceRole(email: string): Promise<void> {
  await callRpc<void>('grant_worktime_device_role', { p_email: email });
}
