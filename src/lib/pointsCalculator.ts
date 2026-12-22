/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { CompanySettings, PayrollRecord, PointsSummary, StaffPoint } from '../types';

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
