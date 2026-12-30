/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { CompanySettings, PayrollRecord, PointsSummary, StaffPoint, StaffProfile } from '../types';

export interface StaffPointsRankingRow {
  staffId: string;
  fullName: string;
  employeeCode: string;
  department: string;
  status: string;
  totalPositive: number;
  totalNegative: number;
  netPoints: number;
  entryCount: number;
  byCategory: Record<string, number>;
  rank: number;
}

export interface MonthlyPointsSummaryRow {
  periodId: string;
  totalPositive: number;
  totalNegative: number;
  netPoints: number;
  staffCount: number;
  entryCount: number;
  highAchiever: StaffPointsRankingRow | null;
  lowAchiever: StaffPointsRankingRow | null;
}

export const POINT_CATEGORY_LABELS: Record<string, string> = {
  OVERTIME: 'Overtime',
  HOLIDAY_WORK: 'Holiday Work',
  OUTDOOR_DUTY: 'Outdoor Duty',
  WITHOUT_LATE: 'Without Late',
  EXTRA_BREAK: 'Extra Break',
  EARLY_LEAVE: 'Early Leave',
  LATE_ARRIVAL: 'Late Arrival',
  LEAVE_CL: 'CL Leave',
  LEAVE_EL: 'EL Leave',
  LEAVE_LWP: 'LWP Leave',
  MANUAL_ADJUSTMENT: 'Manual Adj.',
};

export function formatPointCategory(category: string): string {
  return POINT_CATEGORY_LABELS[category] ?? category.replace(/_/g, ' ');
}

export function formatSignedPoints(value: number): string {
  const rounded = roundPoints(value);
  if (rounded > 0) return `+${rounded.toFixed(2)}`;
  if (rounded < 0) return rounded.toFixed(2);
  return '0.00';
}

export function summarizeStaffLeaderboard(
  points: StaffPoint[],
  staffList: Pick<StaffProfile, 'id' | 'fullName' | 'employeeCode' | 'department' | 'status' | 'isOutsourced'>[]
): StaffPointsRankingRow[] {
  const staffById = new Map(staffList.map((s) => [s.id, s]));
  const buckets = new Map<string, StaffPointsRankingRow>();

  for (const entry of points) {
    const staff = staffById.get(entry.staffId);
    if (staff?.isOutsourced) continue;

    let row = buckets.get(entry.staffId);
    if (!row) {
      row = {
        staffId: entry.staffId,
        fullName: staff?.fullName || entry.staffId,
        employeeCode: staff?.employeeCode || '—',
        department: staff?.department || '—',
        status: staff?.status || 'Active',
        totalPositive: 0,
        totalNegative: 0,
        netPoints: 0,
        entryCount: 0,
        byCategory: {},
        rank: 0,
      };
      buckets.set(entry.staffId, row);
    }

    const val = Math.abs(Number(entry.points) || 0);
    if (entry.pointType === 'POSITIVE') {
      row.totalPositive = roundPoints(row.totalPositive + val);
      row.byCategory[entry.category] = roundPoints((row.byCategory[entry.category] ?? 0) + val);
    } else {
      row.totalNegative = roundPoints(row.totalNegative + val);
      row.byCategory[entry.category] = roundPoints((row.byCategory[entry.category] ?? 0) - val);
    }
    row.netPoints = roundPoints(row.totalPositive - row.totalNegative);
    row.entryCount += 1;
  }

  const ranked = Array.from(buckets.values()).sort((a, b) => {
    if (b.netPoints !== a.netPoints) return b.netPoints - a.netPoints;
    if (b.totalPositive !== a.totalPositive) return b.totalPositive - a.totalPositive;
    return a.fullName.localeCompare(b.fullName);
  });

  return ranked.map((row, idx) => ({ ...row, rank: idx + 1 }));
}

export function summarizeMonthlyPoints(
  points: StaffPoint[],
  staffList: Pick<StaffProfile, 'id' | 'fullName' | 'employeeCode' | 'department' | 'status' | 'isOutsourced'>[]
): MonthlyPointsSummaryRow[] {
  const byPeriod = new Map<string, StaffPoint[]>();
  const outsourcedIds = new Set(staffList.filter((s) => s.isOutsourced).map((s) => s.id));

  for (const entry of points) {
    if (outsourcedIds.has(entry.staffId)) continue;
    const list = byPeriod.get(entry.periodId);
    if (list) {
      list.push(entry);
    } else {
      byPeriod.set(entry.periodId, [entry]);
    }
  }

  return Array.from(byPeriod.entries())
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([periodId, rows]) => {
      const summary = summarizeStaffPoints(rows);
      const leaderboard = summarizeStaffLeaderboard(rows, staffList);
      return {
        periodId,
        totalPositive: summary.totalPositive,
        totalNegative: summary.totalNegative,
        netPoints: summary.netPoints,
        staffCount: leaderboard.length,
        entryCount: rows.length,
        highAchiever: leaderboard[0] ?? null,
        lowAchiever: leaderboard.length > 1 ? leaderboard[leaderboard.length - 1] : null,
      };
    });
}

export interface PointConfig {
  pointSystemEnabled: boolean;
  pointPerOvertimeHour: number;
  pointPerHolidayDay: number;
  pointPerOutdoorDay: number;
  pointWithoutLate: number;
  pointDeductionPerLeaveDay: number;
  pointDeductionPerLate: number;
  pointDeductionPerEarlyLeave: number;
  pointDeductionPerExtraBreak: number;
}

export const DEFAULT_POINT_CONFIG: PointConfig = {
  pointSystemEnabled: true,
  pointPerOvertimeHour: 1.0,
  pointPerHolidayDay: 2.0,
  pointPerOutdoorDay: 1.5,
  pointWithoutLate: 0.25,
  pointDeductionPerLeaveDay: 1.0,
  pointDeductionPerLate: 0.5,
  pointDeductionPerEarlyLeave: 0.5,
  pointDeductionPerExtraBreak: 0.5,
};

export function extractPointConfig(settings?: Partial<CompanySettings> | null): PointConfig {
  return {
    pointSystemEnabled: settings?.pointSystemEnabled ?? DEFAULT_POINT_CONFIG.pointSystemEnabled,
    pointPerOvertimeHour: Number(settings?.pointPerOvertimeHour ?? DEFAULT_POINT_CONFIG.pointPerOvertimeHour),
    pointPerHolidayDay: Number(settings?.pointPerHolidayDay ?? DEFAULT_POINT_CONFIG.pointPerHolidayDay),
    pointPerOutdoorDay: Number(settings?.pointPerOutdoorDay ?? DEFAULT_POINT_CONFIG.pointPerOutdoorDay),
    pointWithoutLate: Number(settings?.pointWithoutLate ?? DEFAULT_POINT_CONFIG.pointWithoutLate),
    pointDeductionPerLeaveDay: Number(settings?.pointDeductionPerLeaveDay ?? DEFAULT_POINT_CONFIG.pointDeductionPerLeaveDay),
    pointDeductionPerLate: Number(settings?.pointDeductionPerLate ?? DEFAULT_POINT_CONFIG.pointDeductionPerLate),
    pointDeductionPerEarlyLeave: Number(settings?.pointDeductionPerEarlyLeave ?? DEFAULT_POINT_CONFIG.pointDeductionPerEarlyLeave),
    pointDeductionPerExtraBreak: Number(settings?.pointDeductionPerExtraBreak ?? DEFAULT_POINT_CONFIG.pointDeductionPerExtraBreak),
  };
}

export function roundPoints(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function summarizeStaffPoints(points: StaffPoint[]): PointsSummary {
  let totalPositive = 0;
  let totalNegative = 0;
  const byCategory: Record<string, number> = {};

  for (const entry of points) {
    const val = Number(entry.points) || 0;
    const signed = entry.pointType === 'POSITIVE' ? Math.abs(val) : -Math.abs(val);
    if (entry.pointType === 'POSITIVE') {
      totalPositive += Math.abs(val);
    } else {
      totalNegative += Math.abs(val);
    }
    byCategory[entry.category] = roundPoints((byCategory[entry.category] ?? 0) + signed);
  }

  return {
    totalPositive: roundPoints(totalPositive),
    totalNegative: roundPoints(totalNegative),
    netPoints: roundPoints(totalPositive - totalNegative),
    byCategory,
  };
}

export function previewPayrollPoints(
  record: Pick<
    PayrollRecord,
    | 'extraHours'
    | 'holidayWorkingDays'
    | 'outdoorWorkingDays'
    | 'clDays'
    | 'elCount'
    | 'lwpDays'
    | 'chargeableLateDays'
    | 'earlyLeaveHours'
    | 'extraBreakHours'
  > & { lateCount?: number; onTimeWorkingDays?: number },
  config: PointConfig = DEFAULT_POINT_CONFIG
): { positive: number; negative: number; net: number } {
  if (!config.pointSystemEnabled) {
    return { positive: 0, negative: 0, net: 0 };
  }

  const withoutLateBonus =
    record.onTimeWorkingDays !== undefined
      ? Math.max(0, record.onTimeWorkingDays) * Math.max(0, config.pointWithoutLate)
      : (record.lateCount ?? record.chargeableLateDays) === 0
      ? Math.max(0, config.pointWithoutLate)
      : 0;

  const positive =
    Math.max(0, record.extraHours) * config.pointPerOvertimeHour +
    Math.max(0, record.holidayWorkingDays) * config.pointPerHolidayDay +
    Math.max(0, record.outdoorWorkingDays) * config.pointPerOutdoorDay +
    withoutLateBonus;

  // CL is neutral (0 points: neither positive nor negative); EL and LWP deduct points
  const negative =
    Math.max(0, record.elCount) * config.pointDeductionPerLeaveDay +
    Math.max(0, record.lwpDays) * config.pointDeductionPerLeaveDay +
    Math.max(0, record.chargeableLateDays) * config.pointDeductionPerLate +
    Math.max(0, record.earlyLeaveHours) * config.pointDeductionPerEarlyLeave +
    Math.max(0, record.extraBreakHours) * config.pointDeductionPerExtraBreak;

  return {
    positive: roundPoints(positive),
    negative: roundPoints(negative),
    net: roundPoints(positive - negative),
  };
}
