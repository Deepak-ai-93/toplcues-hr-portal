/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type UserRole = 'SUPER_ADMIN' | 'HR' | 'STAFF' | 'WORKTIME';

export type EmploymentType = 'Full-Time' | 'Part-Time' | 'Contract' | 'Intern';
export type StaffStatus = 'Active' | 'Inactive' | 'Left';
export type BankAccountType = 'Savings' | 'Current';
export type BankVerificationStatus = 'Pending' | 'Verified' | 'Rejected';

export const STAFF_DEPARTMENTS = [
  'Design',
  'Development',
  'Cinematic',
  'Content',
  'Social Media',
  'Marketing',
  'Management',
] as const;

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  role: UserRole;
  staffId?: string;
  isActive: boolean;
  createdAt: string;
  lastLoginAt: string;
}

export interface StaffProfile {
  id: string; // Document ID (staffId)
  employeeCode: string;
  fullName: string;
  googleEmail: string;
  personalEmail?: string;
  mobile?: string;
  department: string;
  designation: string;
  reportingManager?: string;
  dateOfJoining: string;
  employmentType: EmploymentType;
  isOutsourced?: boolean;
  hourlyRate?: number;
  outsourcingNotes?: string;
  workLocation: string;
  shiftStartTime?: string;
  shiftEndTime?: string;
  breakMinutes?: number;
  monthlySalary: number;
  salaryEffectiveDate: string;
  status: StaffStatus;
  leavingDate?: string;
  leavingReason?: string;
  rejoinedDate?: string;
  notes?: string;
  profilePhotoUrl?: string;
  acceptedTermsVersionId?: string;
  termsAcceptedAt?: string;

  // Masked bank details stored on public staff document
  bankName?: string;
  accountHolderName?: string;
  accountNumberMasked?: string; // e.g. "XXXXXX1234"
  ifsc?: string;
  branchName?: string;
  accountType?: BankAccountType;
  bankVerificationStatus: BankVerificationStatus;
  verifiedBy?: string;
  verifiedAt?: string;
  rejectionReason?: string;

  createdAt: string;
  updatedAt: string;
  cvData?: StaffCvData;
}

export interface StaffCvEducation {
  degreeTitle: string;
  institutionName: string;
  datesAttended: string;
  relevantCoursework?: string;
  thesisProjectTitle?: string;
}

export interface StaffCvExperience {
  jobTitle: string;
  companyName: string;
  cityState: string;
  datesOfEmployment: string;
  responsibilities: string[];
}

export interface StaffCvCertification {
  certificationName: string;
  issuingOrganization: string;
  date: string;
}

export interface StaffCvProject {
  projectTitle: string;
  description: string;
}

export interface StaffCvData {
  name: string;
  address: string;
  cityStateZip: string;
  phone: string;
  email: string;
  linkedIn: string;
  objective: string;
  education: StaffCvEducation[];
  experience: StaffCvExperience[];
  skills: string;
  certifications: StaffCvCertification[];
  projects: StaffCvProject[];
  referencesText: string;
}

export interface SalaryHistoryEntry {
  id: string;
  staffId: string;
  monthlySalary: number;
  effectiveFrom: string;
  effectiveTo?: string;
  changedBy: string;
  changedAt: string;
  reason: string;
}

export type ResignationStatus =
  | 'PENDING_HR'
  | 'PENDING_CEO'
  | 'APPROVED'
  | 'REJECTED'
  | 'WITHDRAWN'
  | 'REVOKED';

export interface ResignationRequest {
  id: string;
  staffId: string;
  requestedByUid?: string;
  requestedByEmail: string;
  requestedByRole: UserRole;
  initiator: 'SELF' | 'ON_BEHALF';
  reason: string;
  lastWorkingDate: string;
  proposedLwd?: string;
  hrApprovedLwd?: string;
  finalLwd?: string;
  lwdChangeReason?: string;
  exitDocsExpiresAt?: string;
  exitModeStartedAt?: string;
  status: ResignationStatus;
  hrReviewedBy?: string;
  hrReviewedAt?: string;
  hrNote?: string;
  ceoReviewedBy?: string;
  ceoReviewedAt?: string;
  ceoNote?: string;
  rejectedBy?: string;
  rejectedAt?: string;
  rejectionStage?: 'HR' | 'CEO';
  rejectionNote?: string;
  withdrawnAt?: string;
  revokedAt?: string;
  revokedBy?: string;
  revokeReason?: string;
  letterDocumentId?: string;
  submittedAt: string;
  updatedAt: string;
}

export type ResignationRevokeStatus = 'PENDING_HR' | 'PENDING_CEO' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN';

export interface ResignationRevoke {
  id: string;
  resignationId: string;
  staffId: string;
  requestedByUid?: string;
  requestedByEmail: string;
  requestedByRole: UserRole;
  initiator: 'SELF' | 'ON_BEHALF';
  reason: string;
  status: ResignationRevokeStatus;
  hrReviewedBy?: string;
  hrReviewedAt?: string;
  hrNote?: string;
  ceoReviewedBy?: string;
  ceoReviewedAt?: string;
  ceoNote?: string;
  rejectedBy?: string;
  rejectedAt?: string;
  rejectionStage?: 'HR' | 'CEO';
  rejectionNote?: string;
  withdrawnAt?: string;
  createdAt: string;
  updatedAt: string;
}

export type RejoinStatus = 'PENDING_HR' | 'PENDING_CEO' | 'APPROVED' | 'REJECTED';

export interface RejoinRequest {
  id: string;
  staffId: string;
  resignationId?: string;
  requestedJoinDate: string;
  reason: string;
  status: RejoinStatus;
  hrReviewedBy?: string;
  hrReviewedAt?: string;
  hrNote?: string;
  ceoReviewedBy?: string;
  ceoReviewedAt?: string;
  ceoNote?: string;
  rejectedBy?: string;
  rejectedAt?: string;
  rejectionStage?: 'HR' | 'CEO';
  rejectionNote?: string;
  createdAt: string;
  updatedAt: string;
}

export type LeaveType = 'CL' | 'EL' | 'LWP';
export type LeaveDuration = 'FULL_DAY' | 'FIRST_HALF' | 'SECOND_HALF' | 'HOURLY';
export type LeaveStatus = 'PENDING' | 'HR_APPROVED' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
export type LeaveHandoverStatus = 'ASSIGNED' | 'ACKNOWLEDGED' | 'COMPLETED' | 'CANCELLED';
export type LeaveCancellationStatus = 'PENDING' | 'HR_APPROVED' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN';

export interface LeaveCancellation {
  id: string;
  leaveRequestId: string;
  staffId: string;
  leaveType: LeaveType;
  leaveDuration?: LeaveDuration;
  leaveHours?: number;
  cancelStartDate: string;
  cancelEndDate: string;
  cancelDays: number;
  cancelHours?: number;
  reason: string;
  status: LeaveCancellationStatus;
  requestedByUid?: string;
  requestedByEmail: string;
  hrReviewedBy?: string;
  hrReviewedAt?: string;
  hrReviewNote?: string;
  ceoReviewedBy?: string;
  ceoReviewedAt?: string;
  ceoReviewNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ActiveColleague {
  id: string;
  employeeCode: string;
  fullName: string;
  department: string;
  designation: string;
}

export interface LeaveHandoverInput {
  assigneeStaffId: string;
  taskSummary: string;
}

export interface LeaveHandover {
  id: string;
  leaveRequestId: string;
  assigneeStaffId: string;
  taskSummary: string;
  status: LeaveHandoverStatus;
  acknowledgedAt?: string;
  completedAt?: string;
  reminderSentAt?: string;
  followupSentAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface LeaveRequest {
  id: string;
  staffId: string;
  leaveType: LeaveType;
  leaveDuration?: LeaveDuration;
  leaveHours?: number;
  startDate: string;
  endDate: string;
  days: number;
  leaveMonth: string;
  reason: string;
  status: LeaveStatus;
  handovers?: LeaveHandover[];
  appliedByUid?: string;
  appliedByEmail: string;
  appliedOnBehalf: boolean;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewNote?: string;
  hrReviewedBy?: string;
  hrReviewedAt?: string;
  hrReviewNote?: string;
  ceoReviewedBy?: string;
  ceoReviewedAt?: string;
  ceoReviewNote?: string;
  cancelledAt?: string;
  submittedAtUtc?: string;
  companyTimezone?: string;
  cutoffApplied?: boolean;
  policyOutcome?: string;
  hrNotifiedAt?: string;
  ceoNotifiedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface LeaveBalance {
  month: string;
  clAllowed: number;
  elAllowed: number;
  clDays: number;
  elDays: number;
  elWithinCl: number;
  lwpDays: number;
  clRemaining: number;
  elRemaining: number;
}

export interface BankChangeRequest {
  id: string;
  staffId: string;
  requesterUid: string;
  accountHolderName: string;
  bankName: string;
  accountNumberMasked: string;
  fullAccountNumber?: string; // transient/server-only before encryption
  ifsc: string;
  branchName: string;
  accountType: BankAccountType;
  upiId?: string;
  status: BankVerificationStatus;
  submittedAt: string;
  reviewedBy?: string;
  reviewedAt?: string;
  rejectionReason?: string;
}

export type PayrollPeriodStatus = 'Draft' | 'Calculated' | 'Finalized' | 'Published' | 'Closed';

export interface PayrollPeriod {
  id: string; // e.g. "2026-07"
  month: string; // e.g. "July"
  year: number; // e.g. 2026
  daysInMonth: number; // e.g. 31
  status: PayrollPeriodStatus;
  ruleVersionId: string;
  termsVersionId: string;
  totalEmployees: number;
  totalBaseSalary: number;
  totalAdditions: number;
  totalDeductions: number;
  totalNetPayout: number;
  createdBy: string;
  createdAt: string;
  finalizedBy?: string;
  finalizedAt?: string;
  publishedBy?: string;
  publishedAt?: string;
}

export interface SalarySegment {
  monthlySalary: number;
  days: number;
}

export interface PayrollInputFields {
  monthlySalary: number;
  salarySegments?: SalarySegment[];
  lwpDays: number;
  clDays: number;
  elCount: number;
  lateCount: number;
  extraBreakHours: number;
  earlyLeaveHours: number;
  extraPayment: number;
  extraHours: number;
  extraHoursClaim?: number;
  holidayWorkingDays: number;
  outdoorWorkingDays: number;
  outstationNightStayDays?: number;
  outdoorClaim?: number;
  holidayWorkingHours: number;
  expenseClaimsTotal?: number;
  remarks?: string;
}

export interface PayrollCalculationBreakdown {
  payrollDays: number;
  perDaySalary: number;
  lwpDeduction: number;
  allowedELWithinCL: number;
  excessCLDays: number;
  excessCLDeduction: number;
  extraELCount: number;
  extraELDeduction: number;
  chargeableLateDays: number;
  lateDeduction: number;
  extraBreakDeduction: number;
  earlyLeaveDeduction: number;
  extraHoursPayment: number;
  holidayDayPayment: number;
  outdoorPayment: number;
  outstationNightStayPayment?: number;
  holidayHourlyPayment: number;
  grossAdditions: number;
  grossEarnings: number;
  totalDeductions: number;
  netSalary: number;
}

export type SlipStatus = 'NotGenerated' | 'Generated' | 'Published' | 'Superseded';
export type EmailDeliveryStatus = 'NotSent' | 'Pending' | 'Processing' | 'Sent' | 'Failed';

export interface PayrollRecord extends PayrollInputFields, PayrollCalculationBreakdown {
  id: string; // staffId
  periodId: string;
  staffId: string;
  employeeCode: string;
  fullName: string;
  department: string;
  designation: string;
  dateOfJoining: string;
  bankName?: string;
  accountNumberMasked?: string;
  ifsc?: string;
  slipVersion: number;
  slipStatus: SlipStatus;
  emailStatus: EmailDeliveryStatus;
  termsVersionId: string;
  ruleVersionId: string;
  updatedAt: string;
}

export interface SalarySlipMetadata {
  id: string; // e.g. "SLIP-2026-07-EMP001-v1"
  slipNumber: string;
  periodId: string;
  staffId: string;
  employeeCode: string;
  fullName: string;
  version: number;
  storagePath?: string;
  netSalary: number;
  netSalaryWords: string;
  termsVersionId: string;
  generatedAt: string;
  publishedAt?: string;
  isSuperseded: boolean;
}

export interface TermsVersion {
  id: string;
  versionNumber: string; // e.g. "1.0", "1.1"
  title: string;
  content: string;
  effectiveDate: string;
  status: 'Draft' | 'Published' | 'Archived';
  createdBy: string;
  createdAt: string;
  publishedBy?: string;
  publishedAt?: string;
  contentHash: string;
}

export interface StaffTermsAcceptance {
  id: string;
  staffId: string;
  termsVersionId: string;
  versionNumber: string;
  acceptedAt: string;
  acceptedByUid?: string;
  userAgent?: string;
}

export interface CompanySettings {
  companyName: string;
  registeredAddress: string;
  companyEmail: string;
  companyPhone: string;
  companyLogoUrl: string;
  salarySlipFooter: string;
  authorizedSignatoryName: string;
  authorizedSignatoryDesignation: string;
  authorizedSignatorySignatureUrl: string;
  payrollEmailSenderName: string;
  payrollEmailSenderAddress: string;
  defaultEmailTemplate: string;
  departments?: string[];
  companyTimezone?: string;
  nextDayLeaveCutoffTime?: string;
  nextDayElOnlyEnabled?: boolean;
  signatureMaxBytes?: number;
  pointSystemEnabled?: boolean;
  exitDocDownloadDays?: number;
  rejoinCooldownDays?: number;
  pointPerOvertimeHour?: number;
  pointPerHolidayDay?: number;
  pointPerOutdoorDay?: number;
  pointWithoutLate?: number;
  pointDeductionPerLeaveDay?: number;
  pointDeductionPerLate?: number;
  pointDeductionPerEarlyLeave?: number;
  pointDeductionPerExtraBreak?: number;
  faceMatchThreshold?: number;
  worktimePinFallbackEnabled?: boolean;
  worktimeAutoResetSeconds?: number;
  worktimeSelfieRetentionDays?: number;
  requireOtApprovalFromWorktime?: boolean;
  worktimeEnabled?: boolean;
  updatedBy: string;
  updatedAt: string;
}

export interface PayrollRateHistoryEntry {
  id: string;
  settingKey: string;
  previousValue?: string;
  newValue?: string;
  updatedBy: string;
  updatedAt: string;
  effectivePeriodId?: string;
}

export interface UserRoleEntry {
  email: string;
  role: 'SUPER_ADMIN' | 'HR' | 'WORKTIME';
  grantedBy?: string;
  createdAt: string;
}

export interface PayrollRuleConfig {
  id: string;
  versionNumber: string;
  clAllowedPerMonth: number; // default: 2
  elAllowedWithinCL: number; // default: 1
  excessELMultiplier: number; // default: 1.5
  lateAllowedGrace: number; // default: 2
  latesPerDeductionBlock: number; // default: 2
  latePenaltyDaysPerPair: number; // default: 0.5
  extraBreakRatePerHour: number; // default: 50
  earlyLeaveRatePerHour: number; // default: 50
  extraHoursRatePerHour: number; // default: 100
  holidayWorkingDayMultiplier: number; // default: 1.5
  outdoorWorkRatePerDay: number; // default: 250
  outstationNightStayRate?: number; // default: 500
  lateGraceMinutes?: number; // default: 10
  holidayHourlyRate: number; // default: 150
  status: 'Active' | 'Archived';
  effectiveFrom: string;
  updatedBy: string;
  updatedAt: string;
}

export interface EmailJob {
  id: string;
  idempotencyKey: string;
  periodId: string;
  staffId: string;
  slipVersion: number;
  recipientEmail: string;
  recipientName: string;
  subject: string;
  status: EmailDeliveryStatus;
  attempts: number;
  lastAttemptAt?: string;
  sentAt?: string;
  providerMessageId?: string;
  errorMessage?: string;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  actorUid: string;
  actorEmail: string;
  actorRole: UserRole | 'SYSTEM';
  action: string;
  entityType: 'STAFF' | 'PAYROLL' | 'SALARY_SLIP' | 'EMAIL' | 'TERMS' | 'SETTINGS' | 'BANK' | 'AUTH' | 'LEAVE' | 'RESIGNATION' | 'POINTS' | 'SALARY_REVISION' | 'DOCUMENT';
  entityId: string;
  timestamp: string;
  details: string;
  ipAddress?: string;
}

export type NotificationType =
  | 'LEAVE_APPLIED'
  | 'LEAVE_HR_APPROVED'
  | 'LEAVE_CEO_APPROVED'
  | 'LEAVE_APPROVED'
  | 'LEAVE_REJECTED'
  | 'LEAVE_CANCELLED'
  | 'LEAVE_HANDOVER_ASSIGNED'
  | 'LEAVE_HANDOVER_ACKNOWLEDGED'
  | 'LEAVE_HANDOVER_COMPLETED'
  | 'LEAVE_HANDOVER_REMINDER'
  | 'LEAVE_HANDOVER_FOLLOWUP'
  | 'LEAVE_HANDOVER_CANCELLED'
  | 'LEAVE_HANDOVER_CONFIRMED'
  | 'LEAVE_EDITED'
  | 'LEAVE_CANCELLATION_REQUESTED'
  | 'LEAVE_CANCELLATION_HR_APPROVED'
  | 'LEAVE_CANCELLATION_APPROVED'
  | 'LEAVE_CANCELLATION_REJECTED'
  | 'LEAVE_CANCELLATION_WITHDRAWN'
  | 'RESIGNATION_SUBMITTED'
  | 'RESIGNATION_HR_APPROVED'
  | 'RESIGNATION_CEO_APPROVED'
  | 'RESIGNATION_REJECTED'
  | 'SALARY_SLIP_SENT'
  | 'SALARY_REVISED'
  | 'OFFER_LETTER_UPLOADED'
  | 'POINT_ADJUSTED'
  | 'SALARY_REVISION_CREATED'
  | 'SALARY_REVISION_APPROVED'
  | 'SALARY_REVISION_REJECTED'
  | 'EXPENSE_SUBMITTED'
  | 'EXPENSE_APPROVED'
  | 'EXPENSE_REJECTED'
  | 'BANK_CHANGE_SUBMITTED'
  | 'BANK_CHANGE_APPROVED'
  | 'BANK_CHANGE_REJECTED'
  | 'TERMS_PUBLISHED'
  | 'RULES_UPDATED';

export type NotificationEntityType = 'LEAVE' | 'RESIGNATION' | 'PAYROLL' | 'STAFF' | 'SETTINGS' | 'POINTS' | 'EXPENSE' | 'TERMS';

export interface Notification {
  id: string;
  recipientUid: string;
  recipientEmail: string;
  actorUid?: string;
  actorEmail?: string;
  actorRole?: string;
  type: NotificationType;
  entityType: NotificationEntityType;
  entityId: string;
  title: string;
  message: string;
  readAt?: string;
  createdAt: string;
}

export type PointType = 'POSITIVE' | 'NEGATIVE';

export type PointCategory =
  | 'OVERTIME'
  | 'HOLIDAY_WORK'
  | 'OUTDOOR_DUTY'
  | 'WITHOUT_LATE'
  | 'EXTRA_BREAK'
  | 'EARLY_LEAVE'
  | 'LATE_ARRIVAL'
  | 'LEAVE_CL'
  | 'LEAVE_EL'
  | 'LEAVE_LWP'
  | 'MANUAL_ADJUSTMENT';

export interface StaffPoint {
  id: string;
  staffId: string;
  periodId: string;
  pointType: PointType;
  category: PointCategory;
  points: number;
  referenceId?: string;
  reason?: string;
  createdBy: string;
  createdAt: string;
}

export interface PointsSummary {
  totalPositive: number;
  totalNegative: number;
  netPoints: number;
  byCategory: Record<string, number>;
}

export type SalaryRevisionStatus = 'PENDING_HR' | 'PENDING_CEO' | 'APPROVED' | 'REJECTED';

export interface SalaryRevision {
  id: string;
  staffId: string;
  currentSalary: number;
  proposedSalary: number;
  effectiveFrom: string;
  reason: string;
  status: SalaryRevisionStatus;
  hrReviewedBy?: string;
  hrReviewedAt?: string;
  hrNote?: string;
  ceoReviewedBy?: string;
  ceoReviewedAt?: string;
  ceoNote?: string;
  rejectedBy?: string;
  rejectedAt?: string;
  rejectionStage?: 'HR' | 'CEO';
  rejectionNote?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type DocumentType =
  | 'OFFER_LETTER'
  | 'RESIGNATION_LETTER'
  | 'EXPERIENCE_LETTER'
  | 'RELIEVING_LETTER'
  | 'FNF_STATEMENT'
  | 'EXIT_SALARY_SLIP'
  | 'OTHER_EXIT_DOC'
  | 'CV_ATTACHMENT'
  | 'CV_SIGNATURE'
  | 'OTHER';

export interface StaffDocument {
  id: string;
  staffId: string;
  documentType: DocumentType;
  fileName: string;
  filePath: string;
  fileSize: number;
  mimeType: string;
  uploadedBy: string;
  uploadedAt: string;
  description?: string;
  visibleFrom?: string;
  expiresAt?: string;
}

export interface LeaveCalendarEntry {
  id: string;
  staffId: string;
  fullName: string;
  employeeCode: string;
  department: string;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  days: number;
  status: LeaveStatus;
}

export interface UnavailableStaffEntry {
  staffId: string;
  fullName: string;
  employeeCode: string;
  department?: string;
  leaveType: LeaveType;
}

export type ExpenseClaimType =
  | 'PETROL_FUEL'
  | 'FOOD'
  | 'TELECALLER_INCENTIVE'
  | 'OUTDOOR_DAY'
  | 'OUTDOOR_NIGHT_STAY'
  | 'EXTRA_HOURS'
  | 'HOLIDAY_DAY'
  | 'HOLIDAY_HOURS'
  | 'OTHER_EXPENSE';
export type ExpenseClaimStatus = 'PENDING' | 'HR_APPROVED' | 'APPROVED' | 'REJECTED';

export interface ExpenseClaim {
  id: string;
  staffId: string;
  claimType: ExpenseClaimType;
  expenseDate: string;
  amount: number;
  description: string;
  status: ExpenseClaimStatus;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewNote?: string;
  hrReviewedBy?: string;
  hrReviewedAt?: string;
  hrReviewNote?: string;
  ceoReviewedBy?: string;
  ceoReviewedAt?: string;
  ceoReviewNote?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// Topclues WorkTime — Face-Scan Attendance Types
// ---------------------------------------------------------------------------

export type AttendancePunchType = 'IN' | 'BREAK_START' | 'BREAK_END' | 'OUT';
export type AttendancePunchSource = 'WORKTIME' | 'MANUAL_HR' | 'MANUAL_CEO' | 'MOBILE_GPS';
export type AttendanceVerificationMethod = 'FACE' | 'PIN_FALLBACK' | 'MANUAL';
export type AttendanceTrustStatus = 'VERIFIED' | 'FLAGGED' | 'MANUAL_EDITED';
export type AttendanceDailyStatus =
  | 'PRESENT'
  | 'LATE'
  | 'ON_BREAK'
  | 'ABSENT'
  | 'LEAVE'
  | 'HALF_DAY'
  | 'FLAGGED';

export interface StaffFaceProfile {
  staffId: string;
  descriptors: number[][];
  referencePhotoPath?: string;
  hasPin?: boolean;
  consentAcceptedAt?: string;
  enrolledBy?: string;
  enrolledAt: string;
  updatedAt: string;
}

export interface WorkTimeRosterMember {
  staffId: string;
  employeeCode: string;
  fullName: string;
  department: string;
  designation: string;
  profilePhotoUrl?: string;
  descriptors: number[][];
  hasFace: boolean;
  hasPin: boolean;
  lastPunchTypeToday?: AttendancePunchType | null;
  lastPunchAtToday?: string | null;
  suggestedNextPunch: AttendancePunchType;
}

export interface WorkTimeSettings {
  companyName: string;
  faceMatchThreshold: number;
  pinFallbackEnabled: boolean;
  autoResetSeconds: number;
  worktimeEnabled: boolean;
}

export interface WorkTimeRosterResponse {
  workDate: string;
  timezone: string;
  settings: WorkTimeSettings;
  staff: WorkTimeRosterMember[];
}

export interface AttendancePunch {
  id: string;
  staffId: string;
  workDate: string;
  punchType: AttendancePunchType;
  punchedAt: string;
  source: AttendancePunchSource;
  verificationMethod: AttendanceVerificationMethod;
  faceMatchScore?: number;
  livenessScore?: number;
  selfiePath?: string;
  trustStatus: AttendanceTrustStatus;
  flagReason?: string;
  offlineQueuedAt?: string;
  createdBy?: string;
  note?: string;
  createdAt: string;
}

export interface AttendanceDailyRecord {
  staffId: string;
  workDate: string;
  firstIn?: string;
  lastOut?: string;
  totalBreakMinutes: number;
  allowedBreakMinutes: number;
  extraBreakMinutes: number;
  grossSpanMinutes: number;
  netWorkingMinutes: number;
  isLate: boolean;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  extraMinutes: number;
  missingPunchOut: boolean;
  flaggedCount: number;
  status: AttendanceDailyStatus;
  manualOverrideBy?: string;
  manualOverrideReason?: string;
  updatedAt: string;
}

export interface MonthlyAttendanceSummaryRow {
  staffId: string;
  employeeCode: string;
  fullName: string;
  department: string;
  presentDays: number;
  lateCount: number;
  extraBreakHours: number;
  earlyLeaveHours: number;
  extraHours: number;
  totalWorkingHours: number;
  flaggedCount: number;
  missingPunchOutCount: number;
}
