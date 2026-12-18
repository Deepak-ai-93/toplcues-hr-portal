/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  AlertTriangle,
  Archive,
  Building2,
  CheckCircle,
  Eye,
  EyeOff,
  FileWarning,
  History,
  Lock,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Shield,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  X
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import {
  BankAccountType,
  BankChangeRequest,
  BankVerificationStatus,
  EmploymentType,
  STAFF_DEPARTMENTS,
  SalaryHistoryEntry,
  StaffDocument,
  StaffProfile,
  StaffStatus,
  UserProfile
} from '../../types';
import {
  addSalaryHistory,
  clearStaffBankDetails,
  downloadStaffDocumentBytes,
  getConfiguredDepartments,
  listAllStaffDocumentsByTypes,
  listBankChangeRequests,
  listProfiles,
  listSalaryHistory,
  listStaff,
  reviewBankChangeRequest,
  saveStaff,
  submitResignation,
  updateStaff
} from '../../lib/api';
import { logAuditEvent } from '../../lib/auditLogger';
import { supabase } from '../../lib/supabase';
import { formatIndianCurrency, formatKolkataDate, formatKolkataDateTime } from '../../lib/payrollCalculator';
import { buildStaffLoginRows, summarizeStaffLogins } from '../../lib/staffLoginUtils';
import { useAuth } from '../../lib/authContext';
import { DecimalInput } from '../../components/DecimalInput';
import { DepartmentManagementPanel } from '../../components/admin/DepartmentManagementPanel';
import { StaffEditModal } from '../../components/staff/StaffEditModal';
import { RejoinStaffModal } from '../../components/staff/RejoinStaffModal';
import { StaffAvatar } from '../../components/staff/StaffAvatar';
import { StaffCvAndDocsPanel } from '../../components/staff/StaffCvAndDocsPanel';
import { generateBulkResumesZip, getBulkResumesZipFileName } from '../../lib/cvPdfGenerator';
import { formatTime12h, ShiftTimePicker } from '../../components/staff/ShiftTimePicker';

export const StaffListPage: React.FC = () => {
  const { userProfile, role } = useAuth();
  const isSuperAdmin = role === 'SUPER_ADMIN';
  const isManagement = role === 'SUPER_ADMIN' || role === 'HR';

  const [staffList, setStaffList] = useState<StaffProfile[]>([]);
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [bankRequests, setBankRequests] = useState<BankChangeRequest[]>([]);
  const [reviewingBankReqId, setReviewingBankReqId] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [bulkDownloadingResumes, setBulkDownloadingResumes] = useState<boolean>(false);
  const [bulkResumeProgress, setBulkResumeProgress] = useState<{ done: number; total: number } | null>(null);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [departmentFilter, setDepartmentFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [loginFilter, setLoginFilter] = useState<'ALL' | 'LOGGED_IN' | 'NOT_LOGGED_IN'>('ALL');

  // Add / Edit Modal State
  const [isAddModalOpen, setIsAddModalOpen] = useState<boolean>(false);
  const [selectedStaff, setSelectedStaff] = useState<StaffProfile | null>(null);
  const [salaryHistory, setSalaryHistory] = useState<SalaryHistoryEntry[]>([]);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState<boolean>(false);

  // Soft Deactivation Modal State
  const [isDeactivateModalOpen, setIsDeactivateModalOpen] = useState<boolean>(false);
  const [deactivateReason, setDeactivateReason] = useState<string>('');
  const [leavingDate, setLeavingDate] = useState<string>(new Date().toISOString().split('T')[0]);

  // Bank Detail Reveal Audited Modal
  const [isBankRevealModalOpen, setIsBankRevealModalOpen] = useState<boolean>(false);
  const [revealedBankDetails, setRevealedBankDetails] = useState<{ fullAccount: string; upi: string } | null>(null);
  const [bankRevealReason, setBankRevealReason] = useState<string>('');

  // Salary Revision Modal State
  const [isSalaryModalOpen, setIsSalaryModalOpen] = useState<boolean>(false);
  const [newSalary, setNewSalary] = useState<number>(0);
  const [salaryEffectiveDate, setSalaryEffectiveDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [salaryReason, setSalaryReason] = useState<string>('');
  const [salarySaving, setSalarySaving] = useState<boolean>(false);
  const [salaryError, setSalaryError] = useState<string | null>(null);

  // Add Staff Form Fields
  const [formData, setFormData] = useState({
    employeeCode: '',
    fullName: '',
    googleEmail: '',
    personalEmail: '',
    mobile: '',
    department: STAFF_DEPARTMENTS[0] as string,
    designation: '',
    reportingManager: '',
    dateOfJoining: new Date().toISOString().split('T')[0],
    employmentType: 'Full-Time' as EmploymentType,
    workLocation: 'Bengaluru HQ',
    shiftStartTime: '09:00',
    shiftEndTime: '17:00',
    breakMinutes: 45,
    monthlySalary: 40000,
    salaryEffectiveDate: new Date().toISOString().split('T')[0],
    notes: '',
    // Bank details
    accountHolderName: '',
    bankName: '',
    accountNumber: '',
    confirmAccountNumber: '',
    ifsc: '',
    branchName: '',
    accountType: 'Savings' as BankAccountType,
    upiId: '',
  });

  const [formErrors, setFormErrors] = useState<string[]>([]);

  const [directoryView, setDirectoryView] = useState<'current' | 'old'>('current');
  const [editingStaff, setEditingStaff] = useState<StaffProfile | null>(null);
  const [rejoiningStaff, setRejoiningStaff] = useState<StaffProfile | null>(null);
  const [resignationStaff, setResignationStaff] = useState<StaffProfile | null>(null);
  const [resignationDate, setResignationDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [resignationReason, setResignationReason] = useState<string>('');
  const [resignationError, setResignationError] = useState<string | null>(null);
  const [resignationSaving, setResignationSaving] = useState<boolean>(false);

  const [departments, setDepartments] = useState<string[]>([...STAFF_DEPARTMENTS]);
  const [isDeptModalOpen, setIsDeptModalOpen] = useState<boolean>(false);
  const [isBankEditModalOpen, setIsBankEditModalOpen] = useState<boolean>(false);
  const [bankEditSaving, setBankEditSaving] = useState<boolean>(false);
  const [bankEditError, setBankEditError] = useState<string | null>(null);
  const [bankEditForm, setBankEditForm] = useState<{
    accountHolderName: string;
    bankName: string;
    accountNumber: string;
    ifsc: string;
    branchName: string;
    accountType: BankAccountType;
    bankVerificationStatus: BankVerificationStatus;
  }>({
    accountHolderName: '',
    bankName: '',
    accountNumber: '',
    ifsc: '',
    branchName: '',
    accountType: 'Savings',
    bankVerificationStatus: 'Verified',
  });

  useEffect(() => {
    loadStaff();
    getConfiguredDepartments().then(setDepartments).catch(() => {});

    const channel = supabase
      .channel('admin_staff_bank_realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'bank_change_requests' },
        () => {
          listBankChangeRequests().then(setBankRequests).catch(() => {});
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'staff' },
        () => {
          listStaff().then(setStaffList).catch(() => {});
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'profiles' },
        () => {
          listProfiles().then(setProfiles).catch(() => {});
        }
      )
      .subscribe();

    async function handleBulkDownloadResumesZip() {
    if (!isManagement || filteredStaff.length === 0 || bulkDownloadingResumes) return;

    setBulkDownloadingResumes(true);
    setBulkResumeProgress({ done: 0, total: filteredStaff.length });
    try {
      const allCvDocs = await listAllStaffDocumentsByTypes(['CV_ATTACHMENT', 'CV_SIGNATURE']).catch(
        () => [] as StaffDocument[]
      );

      const attachmentsByStaff = new Map<string, StaffDocument[]>();
      const signatureByStaff = new Map<string, StaffDocument>();

      for (const doc of allCvDocs) {
        if (doc.documentType === 'CV_ATTACHMENT') {
          const list = attachmentsByStaff.get(doc.staffId) ?? [];
          list.push(doc);
          attachmentsByStaff.set(doc.staffId, list);
        } else if (doc.documentType === 'CV_SIGNATURE' && !signatureByStaff.has(doc.staffId)) {
          signatureByStaff.set(doc.staffId, doc);
        }
      }

      const items = filteredStaff.map((staff) => ({
        staff,
        documents: attachmentsByStaff.get(staff.id) ?? [],
        signatureDoc: signatureByStaff.get(staff.id) ?? null,
      }));

      const zipBlob = await generateBulkResumesZip(
        items,
        downloadStaffDocumentBytes,
        (done, total) => setBulkResumeProgress({ done, total })
      );

      const url = URL.createObjectURL(zipBlob);
      const link = document.createElement('a');
      link.href = url;
      link.download = getBulkResumesZipFileName();
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to generate bulk resumes ZIP.');
    } finally {
      setBulkDownloadingResumes(false);
      setBulkResumeProgress(null);
    }
  }

  return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  async function loadStaff() {
    setLoading(true);
    try {
      const [list, requests, loadedProfiles] = await Promise.all([
        listStaff(),
        listBankChangeRequests().catch(() => [] as BankChangeRequest[]),
        listProfiles().catch(() => [] as UserProfile[]),
      ]);
      setStaffList(list);
      setBankRequests(requests);
      setProfiles(loadedProfiles);
      setSelectedStaff((prev) => (prev ? list.find((s) => s.id === prev.id) ?? prev : null));
    } catch (err) {
      console.warn('Error loading staff:', err);
    } finally {
      setLoading(false);
    }
  }

  async function handleReviewBankRequest(req: BankChangeRequest, decision: 'APPROVE' | 'REJECT') {
    const reason =
      decision === 'REJECT'
        ? window.prompt('Enter rejection reason (optional):') ?? undefined
        : undefined;
    if (decision === 'REJECT' && reason === undefined) return;

    setReviewingBankReqId(req.id);
    try {
      const updatedReq = await reviewBankChangeRequest(req.id, decision, reason);
      setBankRequests((prev) => prev.map((r) => (r.id === updatedReq.id ? updatedReq : r)));
      await logAuditEvent({
        actorUid: userProfile?.uid || 'ADMIN',
        actorEmail: userProfile?.email || 'hr@topclues.in',
        actorRole: role || 'HR',
        action: decision === 'APPROVE' ? 'APPROVE_BANK_CHANGE_REQUEST' : 'REJECT_BANK_CHANGE_REQUEST',
        entityType: 'BANK',
        entityId: req.id,
        details: {
          staffId: req.staffId,
          bankName: req.bankName,
          accountNumberMasked: req.accountNumberMasked,
          ifsc: req.ifsc,
          rejectionReason: reason || null,
        },
      }).catch(() => {});
      await loadStaff();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to review bank change request.');
    } finally {
      setReviewingBankReqId(null);
    }
  }

  const pendingBankRequests = bankRequests.filter((r) => r.status === 'Pending');

  const loginRows = useMemo(
    () => buildStaffLoginRows(staffList, profiles),
    [staffList, profiles]
  );
  const loginByStaffId = useMemo(
    () => new Map(loginRows.map((row) => [row.staff.id, row])),
    [loginRows]
  );
  const loginSummary = useMemo(
    () => summarizeStaffLogins(loginRows),
    [loginRows]
  );

  // Filter staff list
  const viewStaff = staffList.filter((s) =>
    directoryView === 'current' ? s.status === 'Active' : s.status !== 'Active'
  );
  const filteredStaff = viewStaff.filter((s) => {
    const matchesSearch =
      s.fullName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      s.employeeCode.toLowerCase().includes(searchTerm.toLowerCase()) ||
      s.googleEmail.toLowerCase().includes(searchTerm.toLowerCase()) ||
      s.department.toLowerCase().includes(searchTerm.toLowerCase());

    const matchesDept = departmentFilter === 'ALL' || s.department === departmentFilter;
    const matchesStatus = statusFilter === 'ALL' || s.status === statusFilter;
    const loginInfo = loginByStaffId.get(s.id);
    const matchesLogin =
      loginFilter === 'ALL' ||
      (loginFilter === 'LOGGED_IN' ? Boolean(loginInfo?.hasLoggedIn) : !loginInfo?.hasLoggedIn);

    return matchesSearch && matchesDept && matchesStatus && matchesLogin;
  });

  async function handleAddStaffSubmit(e: React.FormEvent) {
    e.preventDefault();
    const errors: string[] = [];

    if (!formData.employeeCode.trim()) errors.push('Employee Code is required.');
    if (!formData.fullName.trim()) errors.push('Full Legal Name is required.');
    if (!formData.googleEmail.trim()) {
      errors.push('Google Email is required.');
    } else if (!formData.googleEmail.includes('@')) {
      errors.push('Invalid Google Email format.');
    }

    if (formData.monthlySalary <= 0) errors.push('Monthly salary must be greater than zero.');

    // Check duplicate employee code or email
    const existsCode = staffList.some(
      (s) => s.employeeCode.trim().toLowerCase() === formData.employeeCode.trim().toLowerCase()
    );
    if (existsCode) errors.push(`Employee code "${formData.employeeCode}" already exists.`);

    const existsEmail = staffList.some(
      (s) => s.googleEmail.trim().toLowerCase() === formData.googleEmail.trim().toLowerCase()
    );
    if (existsEmail) errors.push(`Google email "${formData.googleEmail}" is already registered.`);

    // Bank validation
    if (formData.accountNumber || formData.confirmAccountNumber) {
      if (formData.accountNumber !== formData.confirmAccountNumber) {
        errors.push('Bank Account Number and Confirmation do not match.');
      }
      const ifscRegex = /^[A-Z]{4}0[A-Z0-9]{6}$/;
      if (formData.ifsc && !ifscRegex.test(formData.ifsc.toUpperCase())) {
        errors.push('Invalid Indian IFSC format (e.g. HDFC0001234).');
      }
    }

    if (errors.length > 0) {
      setFormErrors(errors);
      return;
    }

    setFormErrors([]);

    const staffId = `staff_${Date.now()}`;
    const maskedAccount = formData.accountNumber
      ? 'XXXXXX' + formData.accountNumber.slice(-4)
      : undefined;

    const newStaffProfile: StaffProfile = {
      id: staffId,
      employeeCode: formData.employeeCode.trim(),
      fullName: formData.fullName.trim(),
      googleEmail: formData.googleEmail.trim().toLowerCase(),
      personalEmail: formData.personalEmail.trim() || undefined,
      mobile: formData.mobile.trim() || undefined,
      department: formData.department,
      designation: formData.designation.trim() || 'Staff Member',
      reportingManager: formData.reportingManager.trim() || undefined,
      dateOfJoining: formData.dateOfJoining,
      employmentType: formData.employmentType,
      workLocation: formData.workLocation,
      shiftStartTime: formData.shiftStartTime || '09:00',
      shiftEndTime: formData.shiftEndTime || '17:00',
      breakMinutes: Number(formData.breakMinutes) || 45,
      monthlySalary: Number(formData.monthlySalary),
      salaryEffectiveDate: formData.salaryEffectiveDate,
      status: 'Active',
      notes: formData.notes.trim() || undefined,

      bankName: formData.bankName.trim() || undefined,
      accountHolderName: formData.accountHolderName.trim() || undefined,
      accountNumberMasked: maskedAccount,
      ifsc: formData.ifsc.trim().toUpperCase() || undefined,
      branchName: formData.branchName.trim() || undefined,
      accountType: formData.accountType,
      bankVerificationStatus: 'Verified',
      verifiedBy: userProfile?.email,
      verifiedAt: new Date().toISOString(),

      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    try {
      // 1. Create public staff record
      await saveStaff(newStaffProfile);

      // 2. Initial salary history record
      await addSalaryHistory({
        id: `sal_${Date.now()}`,
        staffId,
        monthlySalary: Number(formData.monthlySalary),
        effectiveFrom: formData.salaryEffectiveDate,
        changedBy: userProfile?.email || 'hr@topclues.in',
        changedAt: new Date().toISOString(),
        reason: 'Initial compensation on joining',
      });

      // 3. Log Audit Event
      await logAuditEvent({
        actorUid: userProfile?.uid || 'HR',
        actorEmail: userProfile?.email || 'hr@topclues.in',
        actorRole: role || 'HR',
        action: 'CREATE_STAFF',
        entityType: 'STAFF',
        entityId: staffId,
        details: {
          employeeCode: newStaffProfile.employeeCode,
          fullName: newStaffProfile.fullName,
          googleEmail: newStaffProfile.googleEmail,
          monthlySalary: newStaffProfile.monthlySalary,
        },
      });

      setIsAddModalOpen(false);
      await loadStaff();
    } catch (err) {
      console.error('Add staff error:', err);
      setFormErrors(['Failed to create staff member. Please check connection and permissions.']);
    }
  }

  // Soft Deactivate Staff
  async function handleSoftDeactivate() {
    if (!selectedStaff) return;

    try {
      await updateStaff(selectedStaff.id, {
        status: 'Inactive',
        leavingDate,
        leavingReason: deactivateReason.trim() || undefined,
        updatedAt: new Date().toISOString(),
      });

      await logAuditEvent({
        actorUid: userProfile?.uid || 'HR',
        actorEmail: userProfile?.email || 'hr@topclues.in',
        actorRole: role || 'HR',
        action: 'DEACTIVATE_STAFF',
        entityType: 'STAFF',
        entityId: selectedStaff.id,
        details: {
          employeeCode: selectedStaff.employeeCode,
          fullName: selectedStaff.fullName,
          leavingDate,
          reason: deactivateReason.trim() || 'Not specified',
        },
      });

      setIsDeactivateModalOpen(false);
      setDeactivateReason('');
      await loadStaff();
    } catch (err) {
      console.error('Error deactivating staff:', err);
    }
  }

  async function handleSubmitResignation(e: React.FormEvent) {
    e.preventDefault();
    if (!resignationStaff) return;

    setResignationSaving(true);
    setResignationError(null);
    try {
      await submitResignation({
        lastWorkingDate: resignationDate,
        reason: resignationReason.trim(),
        staffId: resignationStaff.id,
      });
      setResignationStaff(null);
      setResignationReason('');
      alert('Resignation submitted. HR review is the first approval step.');
    } catch (err) {
      setResignationError(err instanceof Error ? err.message : 'Failed to submit resignation.');
    } finally {
      setResignationSaving(false);
    }
  }

  // Reveal Bank Details Audited Workflow
  async function handleRevealBankDetails() {
    if (!selectedStaff || !bankRevealReason.trim()) return;

    try {
      // Record audit log for bank detail access before displaying
      await logAuditEvent({
        actorUid: userProfile?.uid || 'ADMIN',
        actorEmail: userProfile?.email || 'admin@topclues.in',
        actorRole: role || 'HR',
        action: 'REVEAL_BANK_DETAILS',
        entityType: 'BANK',
        entityId: selectedStaff.id,
        details: {
          staffCode: selectedStaff.employeeCode,
          staffName: selectedStaff.fullName,
          reason: bankRevealReason.trim(),
        },
      });

      setRevealedBankDetails({
        fullAccount: selectedStaff.accountNumberMasked || 'Not configured (masked at rest)',
        upi: `${selectedStaff.googleEmail.split('@')[0]}@okaxis`,
      });
    } catch (err) {
      console.error('Reveal bank error:', err);
    }
  }

  function openBankEditModal(staff: StaffProfile) {
    setBankEditError(null);
    setBankEditForm({
      accountHolderName: staff.accountHolderName || staff.fullName || '',
      bankName: staff.bankName || '',
      accountNumber: '',
      ifsc: staff.ifsc || '',
      branchName: staff.branchName || '',
      accountType: staff.accountType || 'Savings',
      bankVerificationStatus: staff.bankVerificationStatus || 'Verified',
    });
    setIsBankEditModalOpen(true);
  }

  async function handleSaveBankDetails(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedStaff || !isManagement) return;

    const bankName = bankEditForm.bankName.trim();
    const holderName = bankEditForm.accountHolderName.trim();
    const ifsc = bankEditForm.ifsc.trim().toUpperCase();
    const rawAccount = bankEditForm.accountNumber.trim();
    const existingMasked = selectedStaff.accountNumberMasked || '';

    if (!holderName) {
      setBankEditError('Account Holder Name is required.');
      return;
    }
    if (!bankName) {
      setBankEditError('Bank Name is required.');
      return;
    }
    if (!rawAccount && !existingMasked) {
      setBankEditError('Account Number is required.');
      return;
    }
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) {
      setBankEditError('Invalid Indian IFSC code format (e.g. HDFC0001234).');
      return;
    }

    const nextMasked = rawAccount ? `XXXXXX${rawAccount.slice(-4)}` : existingMasked;
    const now = new Date().toISOString();
    const patch: Partial<StaffProfile> = {
      accountHolderName: holderName,
      bankName,
      accountNumberMasked: nextMasked,
      ifsc,
      branchName: bankEditForm.branchName.trim() || 'Main Branch',
      accountType: bankEditForm.accountType,
      bankVerificationStatus: bankEditForm.bankVerificationStatus,
      verifiedBy:
        bankEditForm.bankVerificationStatus === 'Verified'
          ? userProfile?.email || 'ceo@topclues.in'
          : undefined,
      verifiedAt: bankEditForm.bankVerificationStatus === 'Verified' ? now : undefined,
      updatedAt: now,
    };

    setBankEditError(null);
    setBankEditSaving(true);
    try {
      await updateStaff(selectedStaff.id, patch);
      await logAuditEvent({
        actorUid: userProfile?.uid || 'SUPER_ADMIN',
        actorEmail: userProfile?.email || 'ceo@topclues.in',
        actorRole: role || 'SUPER_ADMIN',
        action: 'UPDATE_BANK_DETAILS',
        entityType: 'BANK',
        entityId: selectedStaff.id,
        details: {
          staffCode: selectedStaff.employeeCode,
          staffName: selectedStaff.fullName,
          bankName,
          accountNumberMasked: nextMasked,
          ifsc,
          bankVerificationStatus: bankEditForm.bankVerificationStatus,
        },
      });
      setSelectedStaff((prev) => (prev ? { ...prev, ...patch } : prev));
      setRevealedBankDetails(null);
      setIsBankEditModalOpen(false);
      await loadStaff();
    } catch (err) {
      setBankEditError(err instanceof Error ? err.message : 'Failed to update bank details.');
    } finally {
      setBankEditSaving(false);
    }
  }

  async function handleDeleteBankDetails() {
    if (!selectedStaff || !isManagement) return;
    if (
      !window.confirm(
        `Delete all bank details for ${selectedStaff.fullName} (${selectedStaff.employeeCode})?`
      )
    ) {
      return;
    }

    try {
      await clearStaffBankDetails(selectedStaff.id);
      await logAuditEvent({
        actorUid: userProfile?.uid || 'SUPER_ADMIN',
        actorEmail: userProfile?.email || 'ceo@topclues.in',
        actorRole: role || 'SUPER_ADMIN',
        action: 'DELETE_BANK_DETAILS',
        entityType: 'BANK',
        entityId: selectedStaff.id,
        details: {
          staffCode: selectedStaff.employeeCode,
          staffName: selectedStaff.fullName,
        },
      });
      setSelectedStaff((prev) =>
        prev
          ? {
              ...prev,
              bankName: undefined as unknown as string,
              accountHolderName: undefined,
              accountNumberMasked: undefined,
              ifsc: undefined,
              branchName: undefined,
              accountType: undefined,
              bankVerificationStatus: 'Pending',
              verifiedBy: undefined,
              verifiedAt: undefined,
            }
          : prev
      );
      setRevealedBankDetails(null);
      await loadStaff();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to delete bank details.');
    }
  }

  // Salary Revision
  async function handleSalaryRevision() {
    if (!selectedStaff) return;

    if (!Number.isFinite(newSalary) || newSalary <= 0) {
      setSalaryError('Enter a monthly salary greater than zero.');
      return;
    }
    if (!salaryEffectiveDate) {
      setSalaryError('An effective date is required.');
      return;
    }
    if (!salaryReason.trim()) {
      setSalaryError('A reason is required for the audited revision.');
      return;
    }

    setSalarySaving(true);
    setSalaryError(null);
    try {
      const historyId = `sal_${Date.now()}`;
      await addSalaryHistory({
        id: historyId,
        staffId: selectedStaff.id,
        monthlySalary: newSalary,
        effectiveFrom: salaryEffectiveDate,
        changedBy: userProfile?.email || 'hr@topclues.in',
        changedAt: new Date().toISOString(),
        reason: salaryReason.trim(),
      });

      await updateStaff(selectedStaff.id, {
        monthlySalary: newSalary,
        salaryEffectiveDate,
        updatedAt: new Date().toISOString(),
      });

      await logAuditEvent({
        actorUid: userProfile?.uid || 'HR',
        actorEmail: userProfile?.email || 'hr@topclues.in',
        actorRole: role || 'HR',
        action: 'SALARY_REVISION',
        entityType: 'STAFF',
        entityId: selectedStaff.id,
        details: {
          staffCode: selectedStaff.employeeCode,
          oldSalary: selectedStaff.monthlySalary,
          newSalary,
          effectiveFrom: salaryEffectiveDate,
          reason: salaryReason.trim(),
        },
      });

      setSelectedStaff((prev) =>
        prev ? { ...prev, monthlySalary: newSalary, salaryEffectiveDate } : prev
      );
      setIsSalaryModalOpen(false);
      setSalaryReason('');
      await loadStaff();

      try {
        const hist = await listSalaryHistory(selectedStaff.id);
        hist.sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));
        setSalaryHistory(hist);
      } catch {
        // The revision is saved; keep the existing history list if refresh fails.
      }

      alert(
        `Salary revised to ${formatIndianCurrency(newSalary)} effective ${salaryEffectiveDate}.`
      );
    } catch (err) {
      console.error('Salary revision error:', err);
      setSalaryError(err instanceof Error ? err.message : 'Failed to save salary revision.');
    } finally {
      setSalarySaving(false);
    }
  }

  async function openStaffDetail(staff: StaffProfile) {
    setSelectedStaff(staff);
    setIsDetailModalOpen(true);
    setRevealedBankDetails(null);

    // Load salary history
    try {
      const hist = await listSalaryHistory(staff.id);
      hist.sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));
      setSalaryHistory(hist);
    } catch {
      // Continue
    }
  }

  async function handleBulkDownloadResumesZip() {
    if (!isManagement || filteredStaff.length === 0 || bulkDownloadingResumes) return;

    setBulkDownloadingResumes(true);
    setBulkResumeProgress({ done: 0, total: filteredStaff.length });
    try {
      const allCvDocs = await listAllStaffDocumentsByTypes(['CV_ATTACHMENT', 'CV_SIGNATURE']).catch(
        () => [] as StaffDocument[]
      );

      const attachmentsByStaff = new Map<string, StaffDocument[]>();
      const signatureByStaff = new Map<string, StaffDocument>();

      for (const doc of allCvDocs) {
        if (doc.documentType === 'CV_ATTACHMENT') {
          const list = attachmentsByStaff.get(doc.staffId) ?? [];
          list.push(doc);
          attachmentsByStaff.set(doc.staffId, list);
        } else if (doc.documentType === 'CV_SIGNATURE' && !signatureByStaff.has(doc.staffId)) {
          signatureByStaff.set(doc.staffId, doc);
        }
      }

      const items = filteredStaff.map((staff) => ({
        staff,
        documents: attachmentsByStaff.get(staff.id) ?? [],
        signatureDoc: signatureByStaff.get(staff.id) ?? null,
      }));

      const zipBlob = await generateBulkResumesZip(
        items,
        downloadStaffDocumentBytes,
        (done, total) => setBulkResumeProgress({ done, total })
      );

      const url = URL.createObjectURL(zipBlob);
      const link = document.createElement('a');
      link.href = url;
      link.download = getBulkResumesZipFileName();
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to generate bulk resumes ZIP.');
    } finally {
      setBulkDownloadingResumes(false);
      setBulkResumeProgress(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Staff Directory & Profiles
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Manage employee master data, role assignments, compensation revisions, and bank verifications.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isManagement && (
            <button
              type="button"
              onClick={handleBulkDownloadResumesZip}
              disabled={loading || filteredStaff.length === 0 || bulkDownloadingResumes}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
            >
              <Archive className="w-3.5 h-3.5" />
              <span>
                {bulkDownloadingResumes
                  ? bulkResumeProgress
                    ? `Preparing ZIP (${bulkResumeProgress.done}/${bulkResumeProgress.total})...`
                    : 'Preparing ZIP...'
                  : `Bulk Download Resumes (${filteredStaff.length})`}
              </span>
            </button>
          )}
          {isSuperAdmin && (
            <button
              onClick={() => setIsDeptModalOpen(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <Building2 className="w-3.5 h-3.5" />
              <span>Manage Departments</span>
            </button>
          )}
          <button
            onClick={() => {
              setFormErrors([]);
              setFormData((prev) => ({
                ...prev,
                department: departments.includes(prev.department)
                  ? prev.department
                  : departments[0] || STAFF_DEPARTMENTS[0],
              }));
              setIsAddModalOpen(true);
            }}
            className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shadow-sm"
          >
            <UserPlus className="w-4 h-4" />
            <span>Add New Staff</span>
          </button>
        </div>
      </div>

      {pendingBankRequests.length > 0 && (
        <div className="bg-amber-50/70 dark:bg-amber-950/20 rounded-xl border border-amber-200 dark:border-amber-900/60 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Building2 className="w-4 h-4 text-amber-700 dark:text-amber-300" />
              <h2 className="text-xs font-bold uppercase tracking-wider text-amber-900 dark:text-amber-200">
                Pending Bank Change Requests ({pendingBankRequests.length})
              </h2>
            </div>
            <span className="text-[11px] text-amber-700 dark:text-amber-300">
              Approve to update the employee&apos;s bank profile and notify them.
            </span>
          </div>

          <div className="space-y-2">
            {pendingBankRequests.map((req) => {
              const emp = staffList.find((s) => s.id === req.staffId);
              const isBusy = reviewingBankReqId === req.id;
              async function handleBulkDownloadResumesZip() {
    if (!isManagement || filteredStaff.length === 0 || bulkDownloadingResumes) return;

    setBulkDownloadingResumes(true);
    setBulkResumeProgress({ done: 0, total: filteredStaff.length });
    try {
      const allCvDocs = await listAllStaffDocumentsByTypes(['CV_ATTACHMENT', 'CV_SIGNATURE']).catch(
        () => [] as StaffDocument[]
      );

      const attachmentsByStaff = new Map<string, StaffDocument[]>();
      const signatureByStaff = new Map<string, StaffDocument>();

      for (const doc of allCvDocs) {
        if (doc.documentType === 'CV_ATTACHMENT') {
          const list = attachmentsByStaff.get(doc.staffId) ?? [];
          list.push(doc);
          attachmentsByStaff.set(doc.staffId, list);
        } else if (doc.documentType === 'CV_SIGNATURE' && !signatureByStaff.has(doc.staffId)) {
          signatureByStaff.set(doc.staffId, doc);
        }
      }

      const items = filteredStaff.map((staff) => ({
        staff,
        documents: attachmentsByStaff.get(staff.id) ?? [],
        signatureDoc: signatureByStaff.get(staff.id) ?? null,
      }));

      const zipBlob = await generateBulkResumesZip(
        items,
        downloadStaffDocumentBytes,
        (done, total) => setBulkResumeProgress({ done, total })
      );

      const url = URL.createObjectURL(zipBlob);
      const link = document.createElement('a');
      link.href = url;
      link.download = getBulkResumesZipFileName();
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to generate bulk resumes ZIP.');
    } finally {
      setBulkDownloadingResumes(false);
      setBulkResumeProgress(null);
    }
  }

  return (
                <div
                  key={req.id}
                  className="bg-white dark:bg-slate-900 rounded-lg border border-amber-200/80 dark:border-slate-800 p-3 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {emp ? `${emp.fullName} (${emp.employeeCode})` : req.staffId}
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-300">
                      Holder: <span className="font-medium">{req.accountHolderName}</span> · Bank:{' '}
                      <span className="font-medium">{req.bankName}</span> · A/C:{' '}
                      <span className="font-mono">{req.accountNumberMasked}</span> · IFSC:{' '}
                      <span className="font-mono">{req.ifsc}</span> · {req.accountType}
                      {req.upiId ? ` · UPI: ${req.upiId}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleReviewBankRequest(req, 'APPROVE')}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      {isBusy ? 'Processing...' : 'Approve & Apply'}
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleReviewBankRequest(req, 'REJECT')}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-900 disabled:opacity-50"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Real-time Login Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <button
          type="button"
          onClick={() => {
            setDirectoryView('current');
            setLoginFilter('ALL');
          }}
          className={`text-left bg-white dark:bg-slate-900 p-3.5 rounded-xl border transition-colors cursor-pointer ${
            loginFilter === 'ALL'
              ? 'border-slate-400 dark:border-slate-600 shadow-xs'
              : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
          }`}
        >
          <div className="text-[11px] font-medium text-slate-500 flex items-center justify-between">
            <span>Total Active Staff</span>
            <Users className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-1.5 text-xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {loginSummary.activeCount}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            Click to show all active employees
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setDirectoryView('current');
            setLoginFilter('LOGGED_IN');
          }}
          className={`text-left bg-white dark:bg-slate-900 p-3.5 rounded-xl border transition-colors cursor-pointer ${
            loginFilter === 'LOGGED_IN'
              ? 'border-emerald-500 ring-1 ring-emerald-500/30 shadow-xs'
              : 'border-emerald-200/80 dark:border-emerald-800/50 hover:border-emerald-400'
          }`}
        >
          <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 flex items-center justify-between">
            <span>Active Login (Logged In)</span>
            <UserCheck className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
              {loginSummary.activeLoggedInCount}
            </span>
            <span className="text-xs font-semibold text-emerald-600/80 dark:text-emerald-400/80 tabular-nums">
              ({loginSummary.loginAdoptionPct}%)
            </span>
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            Click to view logged-in employees
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setDirectoryView('current');
            setLoginFilter('NOT_LOGGED_IN');
          }}
          className={`text-left bg-white dark:bg-slate-900 p-3.5 rounded-xl border transition-colors cursor-pointer ${
            loginFilter === 'NOT_LOGGED_IN'
              ? 'border-amber-500 ring-1 ring-amber-500/30 shadow-xs'
              : 'border-amber-200/80 dark:border-amber-800/50 hover:border-amber-400'
          }`}
        >
          <div className="text-[11px] font-medium text-amber-700 dark:text-amber-400 flex items-center justify-between">
            <span>Not Active Login (Pending)</span>
            <UserX className="w-4 h-4 text-amber-500" />
          </div>
          <div className="mt-1.5 text-xl font-bold text-amber-600 dark:text-amber-400 tabular-nums">
            {loginSummary.activeNotLoggedInCount}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            Click to view employees not logged in yet
          </div>
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <button
          onClick={() => setDirectoryView('current')}
          className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
            directoryView === 'current'
              ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
              : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50'
          }`}
        >
          Current Staffs ({staffList.filter((s) => s.status === 'Active').length})
        </button>
        <button
          onClick={() => setDirectoryView('old')}
          className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
            directoryView === 'old'
              ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
              : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50'
          }`}
        >
          Old Staffs ({staffList.filter((s) => s.status !== 'Active').length})
        </button>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
        <div className="relative flex-1 min-w-[200px] sm:min-w-[240px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search by name, code, email, or department..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 focus:outline-none focus:ring-1 focus:ring-slate-900 text-slate-900 dark:text-slate-100 placeholder-slate-400"
          />
        </div>

        <div className="flex items-center gap-2">
          <select
            value={departmentFilter}
            onChange={(e) => setDepartmentFilter(e.target.value)}
            className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300"
          >
            <option value="ALL">All Departments</option>
            {departments.map((dept) => (
              <option key={dept} value={dept}>
                {dept}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300"
          >
            <option value="ALL">All Statuses</option>
            <option value="Active">Active</option>
            <option value="Inactive">Inactive</option>
            <option value="Left">Left</option>
          </select>

          <select
            value={loginFilter}
            onChange={(e) => setLoginFilter(e.target.value as 'ALL' | 'LOGGED_IN' | 'NOT_LOGGED_IN')}
            className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300"
          >
            <option value="ALL">All Logins</option>
            <option value="LOGGED_IN">Active Login ({loginSummary.activeLoggedInCount})</option>
            <option value="NOT_LOGGED_IN">Not Logged In ({loginSummary.activeNotLoggedInCount})</option>
          </select>
        </div>
      </div>

      {/* Staff Table */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-3 px-4 font-semibold">Emp Code</th>
                <th className="py-3 px-4 font-semibold">Employee</th>
                <th className="py-3 px-4 font-semibold">Department & Role</th>
                <th className="py-3 px-4 font-semibold">Google Email</th>
                <th className="py-3 px-4 font-semibold text-right">Monthly Salary</th>
                <th className="py-3 px-4 font-semibold">Bank Details</th>
                <th className="py-3 px-4 font-semibold">Portal Login</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                {directoryView === 'old' && (
                  <>
                    <th className="py-3 px-4 font-semibold">Leaving Date</th>
                    <th className="py-3 px-4 font-semibold">Leaving Reason</th>
                    <th className="py-3 px-4 font-semibold">Rejoined On</th>
                  </>
                )}
                <th className="py-3 px-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredStaff.length === 0 ? (
                <tr>
                  <td colSpan={directoryView === 'old' ? 12 : 9} className="py-8 text-center text-slate-400">
                    No staff records found matching criteria.
                  </td>
                </tr>
              ) : (
                filteredStaff.map((staff) => (
                  <tr key={staff.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className="inline-block px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-mono text-[11px] font-semibold">
                        {staff.employeeCode}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => openStaffDetail(staff)}
                        className="flex items-center gap-3 text-left group"
                      >
                        <StaffAvatar staff={staff} size="sm" />
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-slate-100 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                            {staff.fullName}
                          </div>
                          <div className="text-[11px] font-mono text-slate-400">
                            Joined {formatKolkataDate(staff.dateOfJoining)}
                          </div>
                        </div>
                      </button>
                    </td>

                    <td className="py-3 px-4">
                      <div className="text-slate-800 dark:text-slate-200">{staff.department}</div>
                      <div className="text-[11px] text-slate-400">
                        {staff.designation} · Break:{' '}
                        {(staff.breakMinutes ?? 45) === 60
                          ? '1 hour'
                          : `${staff.breakMinutes ?? 45} min`}
                      </div>
                    </td>

                    <td className="py-3 px-4 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                      {staff.googleEmail}
                    </td>

                    <td className="py-3 px-4 text-right font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {formatIndianCurrency(staff.monthlySalary)}
                    </td>

                    <td className="py-3 px-4">
                      {isManagement ? (
                        <div className="space-y-0.5 min-w-[165px]">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-medium text-slate-800 dark:text-slate-200">
                              {staff.bankName || 'Not configured'}
                            </span>
                            {staff.bankVerificationStatus === 'Verified' ? (
                              <span className="text-[10px] text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 px-1.5 py-0.2 rounded font-medium">
                                Verified
                              </span>
                            ) : (
                              <span className="text-[10px] text-amber-600 bg-amber-50 dark:bg-amber-950/40 px-1.5 py-0.2 rounded font-medium">
                                {staff.bankVerificationStatus || 'Pending'}
                              </span>
                            )}
                          </div>
                          {(staff.accountNumberMasked || staff.ifsc) && (
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                              {staff.accountNumberMasked || '—'}
                              {staff.ifsc ? ` · ${staff.ifsc}` : ''}
                            </div>
                          )}
                          {staff.accountHolderName && (
                            <div className="text-[11px] text-slate-400 truncate max-w-[190px]">
                              {staff.accountHolderName}
                              {staff.accountType ? ` (${staff.accountType})` : ''}
                            </div>
                          )}
                          {pendingBankRequests.some((r) => r.staffId === staff.id) && (
                            <div className="text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                              Pending Bank Update
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400">Restricted</span>
                      )}
                    </td>

                    <td className="py-3 px-4 whitespace-nowrap">
                      {(() => {
                        const loginInfo = loginByStaffId.get(staff.id);
                        if (loginInfo?.hasLoggedIn) {
                          async function handleBulkDownloadResumesZip() {
    if (!isManagement || filteredStaff.length === 0 || bulkDownloadingResumes) return;

    setBulkDownloadingResumes(true);
    setBulkResumeProgress({ done: 0, total: filteredStaff.length });
    try {
      const allCvDocs = await listAllStaffDocumentsByTypes(['CV_ATTACHMENT', 'CV_SIGNATURE']).catch(
        () => [] as StaffDocument[]
      );

      const attachmentsByStaff = new Map<string, StaffDocument[]>();
      const signatureByStaff = new Map<string, StaffDocument>();

      for (const doc of allCvDocs) {
        if (doc.documentType === 'CV_ATTACHMENT') {
          const list = attachmentsByStaff.get(doc.staffId) ?? [];
          list.push(doc);
          attachmentsByStaff.set(doc.staffId, list);
        } else if (doc.documentType === 'CV_SIGNATURE' && !signatureByStaff.has(doc.staffId)) {
          signatureByStaff.set(doc.staffId, doc);
        }
      }

      const items = filteredStaff.map((staff) => ({
        staff,
        documents: attachmentsByStaff.get(staff.id) ?? [],
        signatureDoc: signatureByStaff.get(staff.id) ?? null,
      }));

      const zipBlob = await generateBulkResumesZip(
        items,
        downloadStaffDocumentBytes,
        (done, total) => setBulkResumeProgress({ done, total })
      );

      const url = URL.createObjectURL(zipBlob);
      const link = document.createElement('a');
      link.href = url;
      link.download = getBulkResumesZipFileName();
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to generate bulk resumes ZIP.');
    } finally {
      setBulkDownloadingResumes(false);
      setBulkResumeProgress(null);
    }
  }

  return (
                            <div className="space-y-0.5">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                                <UserCheck className="w-3 h-3" />
                                Active Login
                              </span>
                              {loginInfo.profile?.lastLoginAt && (
                                <div className="text-[10px] text-slate-400 font-mono">
                                  {formatKolkataDateTime(loginInfo.profile.lastLoginAt)}
                                </div>
                              )}
                            </div>
                          );
                        }
                        async function handleBulkDownloadResumesZip() {
    if (!isManagement || filteredStaff.length === 0 || bulkDownloadingResumes) return;

    setBulkDownloadingResumes(true);
    setBulkResumeProgress({ done: 0, total: filteredStaff.length });
    try {
      const allCvDocs = await listAllStaffDocumentsByTypes(['CV_ATTACHMENT', 'CV_SIGNATURE']).catch(
        () => [] as StaffDocument[]
      );

      const attachmentsByStaff = new Map<string, StaffDocument[]>();
      const signatureByStaff = new Map<string, StaffDocument>();

      for (const doc of allCvDocs) {
        if (doc.documentType === 'CV_ATTACHMENT') {
          const list = attachmentsByStaff.get(doc.staffId) ?? [];
          list.push(doc);
          attachmentsByStaff.set(doc.staffId, list);
        } else if (doc.documentType === 'CV_SIGNATURE' && !signatureByStaff.has(doc.staffId)) {
          signatureByStaff.set(doc.staffId, doc);
        }
      }

      const items = filteredStaff.map((staff) => ({
        staff,
        documents: attachmentsByStaff.get(staff.id) ?? [],
        signatureDoc: signatureByStaff.get(staff.id) ?? null,
      }));

      const zipBlob = await generateBulkResumesZip(
        items,
        downloadStaffDocumentBytes,
        (done, total) => setBulkResumeProgress({ done, total })
      );

      const url = URL.createObjectURL(zipBlob);
      const link = document.createElement('a');
      link.href = url;
      link.download = getBulkResumesZipFileName();
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to generate bulk resumes ZIP.');
    } finally {
      setBulkDownloadingResumes(false);
      setBulkResumeProgress(null);
    }
  }

  return (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
                            <UserX className="w-3 h-3" />
                            Not Logged In
                          </span>
                        );
                      })()}
                    </td>

                    <td className="py-3 px-4">
                      <span
                        className={`inline-block px-2 py-0.5 rounded text-[11px] font-medium ${
                          staff.status === 'Active'
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                        }`}
                      >
                        {staff.status}
                      </span>
                    </td>

                    {directoryView === 'old' && (
                      <>
                        <td className="py-3 px-4 text-[11px] font-mono text-slate-600 dark:text-slate-400">
                          {staff.leavingDate ? formatKolkataDate(staff.leavingDate) : '—'}
                        </td>
                        <td className="py-3 px-4 text-[11px] text-slate-600 dark:text-slate-400 max-w-[220px] whitespace-normal">
                          {staff.leavingReason || '—'}
                        </td>
                        <td className="py-3 px-4 text-[11px] font-mono text-slate-600 dark:text-slate-400">
                          {staff.rejoinedDate ? formatKolkataDate(staff.rejoinedDate) : '—'}
                        </td>
                      </>
                    )}

                    <td className="py-3 px-4 text-right">
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <button
                          onClick={() => openStaffDetail(staff)}
                          className="px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 rounded transition-colors"
                        >
                          Details
                        </button>

                        <button
                          onClick={() => setEditingStaff(staff)}
                          className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 rounded transition-colors"
                        >
                          <Pencil className="w-3 h-3" />
                          <span>Edit</span>
                        </button>

                        {staff.status === 'Active' ? (
                          <button
                            onClick={() => {
                              setSelectedStaff(staff);
                              setIsDeactivateModalOpen(true);
                            }}
                            className="px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded transition-colors"
                          >
                            Deactivate
                          </button>
                        ) : (
                          <button
                            onClick={() => setRejoiningStaff(staff)}
                            className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 rounded transition-colors"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Rejoin</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ADD STAFF MODAL */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 w-full max-w-2xl rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden my-8">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Add New Staff Member
                </h2>
                <p className="text-xs text-slate-500">
                  Role is automatically assigned as STAFF. Only Super Admin can configure management roles.
                </p>
              </div>
              <button
                onClick={() => setIsAddModalOpen(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                &times;
              </button>
            </div>

            <form onSubmit={handleAddStaffSubmit} className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
              {formErrors.length > 0 && (
                <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-lg text-xs text-red-700 dark:text-red-300 space-y-1">
                  {formErrors.map((err, i) => (
                    <div key={i}>• {err}</div>
                  ))}
                </div>
              )}

              {/* Section 1: Employment Details */}
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
                  1. Employment Details
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">
                      Employee Code *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. EMP-028"
                      value={formData.employeeCode}
                      onChange={(e) => setFormData({ ...formData, employeeCode: e.target.value })}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">
                      Full Legal Name *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Meera Krishnan"
                      value={formData.fullName}
                      onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">
                      Google Login Email * (Must match Google Sign-In)
                    </label>
                    <input
                      type="email"
                      required
                      placeholder="meera@topclues.in"
                      value={formData.googleEmail}
                      onChange={(e) => setFormData({ ...formData, googleEmail: e.target.value })}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">
                      Personal Email
                    </label>
                    <input
                      type="email"
                      placeholder="meera.personal@gmail.com"
                      value={formData.personalEmail}
                      onChange={(e) => setFormData({ ...formData, personalEmail: e.target.value })}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">
                      Mobile Number
                    </label>
                    <input
                      type="text"
                      placeholder="+91 98765 43210"
                      value={formData.mobile}
                      onChange={(e) => setFormData({ ...formData, mobile: e.target.value })}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">
                      Department
                    </label>
                    <select
                      value={formData.department}
                      onChange={(e) => setFormData({ ...formData, department: e.target.value })}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                    >
                      {departments.map((department) => (
                        <option key={department} value={department}>
                          {department}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">
                      Designation
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Software Engineer"
                      value={formData.designation}
                      onChange={(e) => setFormData({ ...formData, designation: e.target.value })}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">
                      Date of Joining
                    </label>
                    <input
                      type="date"
                      value={formData.dateOfJoining}
                      onChange={(e) => setFormData({ ...formData, dateOfJoining: e.target.value })}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">
                      Monthly Salary (INR / ₹) *
                    </label>
                    <DecimalInput
                      required
                      value={formData.monthlySalary}
                      onChange={(monthlySalary) => setFormData({ ...formData, monthlySalary })}
                      placeholder="e.g. 40000"
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-semibold"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">
                      Salary Effective Date *
                    </label>
                    <input
                      type="date"
                      required
                      value={formData.salaryEffectiveDate}
                      onChange={(e) => setFormData({ ...formData, salaryEffectiveDate: e.target.value })}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">
                      Work Location
                    </label>
                    <input
                      type="text"
                      value={formData.workLocation}
                      onChange={(e) => setFormData({ ...formData, workLocation: e.target.value })}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <ShiftTimePicker
                    label="Shift Start Time *"
                    value={formData.shiftStartTime}
                    onChange={(val) => setFormData({ ...formData, shiftStartTime: val })}
                  />

                  <ShiftTimePicker
                    label="Shift End Time *"
                    value={formData.shiftEndTime}
                    onChange={(val) => setFormData({ ...formData, shiftEndTime: val })}
                  />

                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">
                      Daily Break Timing
                    </label>
                    <select
                      value={formData.breakMinutes}
                      onChange={(e) =>
                        setFormData({ ...formData, breakMinutes: Number(e.target.value) })
                      }
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                    >
                      <option value={15}>15 min</option>
                      <option value={30}>30 min</option>
                      <option value={45}>45 min</option>
                      <option value={60}>1 hour (60 min)</option>
                    </select>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Extra break beyond this is deducted at ₹50/hr.
                    </p>
                  </div>
                </div>
              </div>

              {/* Section 2: Bank Details */}
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
                  2. Banking Information (Encrypted & Masked)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">
                      Account Holder Name
                    </label>
                    <input
                      type="text"
                      placeholder="As per bank passbook"
                      value={formData.accountHolderName}
                      onChange={(e) => setFormData({ ...formData, accountHolderName: e.target.value })}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">
                      Bank Name
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. HDFC Bank, ICICI Bank"
                      value={formData.bankName}
                      onChange={(e) => setFormData({ ...formData, bankName: e.target.value })}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">
                      Account Number
                    </label>
                    <input
                      type="password"
                      placeholder="Enter account number"
                      value={formData.accountNumber}
                      onChange={(e) => setFormData({ ...formData, accountNumber: e.target.value })}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">
                      Confirm Account Number
                    </label>
                    <input
                      type="text"
                      placeholder="Re-type account number"
                      value={formData.confirmAccountNumber}
                      onChange={(e) => setFormData({ ...formData, confirmAccountNumber: e.target.value })}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">
                      IFSC Code (11 alphanumeric characters)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. HDFC0001234"
                      value={formData.ifsc}
                      onChange={(e) => setFormData({ ...formData, ifsc: e.target.value.toUpperCase() })}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">
                      Branch Name
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Koramangala"
                      value={formData.branchName}
                      onChange={(e) => setFormData({ ...formData, branchName: e.target.value })}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-4 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 rounded-lg hover:bg-slate-800"
                >
                  Save Staff Profile
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* STAFF DETAIL & REVISION MODAL */}
      {isDetailModalOpen && selectedStaff && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 w-full max-w-2xl rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden my-8">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <StaffAvatar
                  staff={selectedStaff}
                  photoUrlOverride={
                    selectedStaff.profilePhotoUrl ||
                    loginByStaffId.get(selectedStaff.id)?.profile?.photoURL
                  }
                  size="lg"
                />
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                    {selectedStaff.fullName}
                  </h2>
                  <p className="text-xs text-slate-500 truncate">
                    {selectedStaff.employeeCode} · {selectedStaff.department} · {selectedStaff.designation}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsDetailModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 shrink-0"
              >
                &times;
              </button>
            </div>

            <div className="p-6 space-y-6 max-h-[75vh] overflow-y-auto text-xs">
              {/* Profile Details Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800">
                <div>
                  <span className="text-slate-400">Google Email:</span>
                  <div className="font-mono text-slate-800 dark:text-slate-200">{selectedStaff.googleEmail}</div>
                </div>
                <div>
                  <span className="text-slate-400">Monthly Compensation:</span>
                  <div className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                    {formatIndianCurrency(selectedStaff.monthlySalary)}
                  </div>
                </div>
                <div>
                  <span className="text-slate-400">Employment Type:</span>
                  <div className="text-slate-800 dark:text-slate-200">{selectedStaff.employmentType}</div>
                </div>
                <div>
                  <span className="text-slate-400">Work Location:</span>
                  <div className="text-slate-800 dark:text-slate-200">{selectedStaff.workLocation}</div>
                </div>
                <div>
                  <span className="text-slate-400">Shift Timing:</span>
                  <div className="font-mono text-slate-800 dark:text-slate-200">
                    {formatTime12h(selectedStaff.shiftStartTime)} – {formatTime12h(selectedStaff.shiftEndTime)}
                  </div>
                </div>
                <div>
                  <span className="text-slate-400">Daily Break Timing:</span>
                  <div className="font-mono text-slate-800 dark:text-slate-200">
                    {(selectedStaff.breakMinutes ?? 45) === 60
                      ? '1 hour (60 min)'
                      : `${selectedStaff.breakMinutes ?? 45} min`}{' '}
                    <span className="text-[11px] font-sans text-slate-400">
                      (₹50/hr if exceeded)
                    </span>
                  </div>
                </div>
                {selectedStaff.leavingDate && (
                  <div>
                    <span className="text-slate-400">Leaving Date:</span>
                    <div className="font-mono text-slate-800 dark:text-slate-200">
                      {formatKolkataDate(selectedStaff.leavingDate)}
                    </div>
                  </div>
                )}
                {selectedStaff.leavingReason && (
                  <div>
                    <span className="text-slate-400">Leaving Reason:</span>
                    <div className="text-slate-800 dark:text-slate-200">{selectedStaff.leavingReason}</div>
                  </div>
                )}
                {selectedStaff.rejoinedDate && (
                  <div>
                    <span className="text-slate-400">Rejoined On:</span>
                    <div className="font-mono text-emerald-600 dark:text-emerald-400">
                      {formatKolkataDate(selectedStaff.rejoinedDate)}
                    </div>
                  </div>
                )}
              </div>

              {/* Audited Bank Details Card */}
              <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-slate-400" />
                    <span>Protected Banking Information</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {!revealedBankDetails ? (
                      <button
                        onClick={() => {
                          setBankRevealReason('');
                          setIsBankRevealModalOpen(true);
                        }}
                        className="text-xs text-indigo-600 dark:text-indigo-400 font-semibold hover:underline flex items-center gap-1"
                      >
                        <Eye className="w-3 h-3" />
                        <span>Reveal Full Bank Details (Audited)</span>
                      </button>
                    ) : (
                      <span className="text-[11px] text-amber-600 font-mono">
                        Decrypted for Session (Logged)
                      </span>
                    )}
                    {isManagement && (
                      <>
                        <button
                          onClick={() => openBankEditModal(selectedStaff)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/40 rounded hover:bg-indigo-100"
                        >
                          <Pencil className="w-3 h-3" />
                          <span>{selectedStaff.bankName ? 'Edit Bank' : 'Add Bank'}</span>
                        </button>
                        {(selectedStaff.bankName || selectedStaff.accountNumberMasked || selectedStaff.ifsc) && (
                          <button
                            onClick={handleDeleteBankDetails}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 rounded hover:bg-red-100"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Delete</span>
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-slate-700 dark:text-slate-300">
                  <div>
                    <span className="text-slate-400">Account Holder:</span>
                    <div>{selectedStaff.accountHolderName || 'Not configured'}</div>
                  </div>
                  <div>
                    <span className="text-slate-400">Bank Name:</span>
                    <div>{selectedStaff.bankName || 'Not configured'}</div>
                  </div>
                  <div>
                    <span className="text-slate-400">Account Number:</span>
                    <div className="font-mono">
                      {revealedBankDetails
                        ? revealedBankDetails.fullAccount
                        : selectedStaff.accountNumberMasked || 'Not configured'}
                    </div>
                  </div>
                  <div>
                    <span className="text-slate-400">IFSC Code:</span>
                    <div className="font-mono">{selectedStaff.ifsc || 'Not configured'}</div>
                  </div>
                  <div>
                    <span className="text-slate-400">Branch &amp; Type:</span>
                    <div>
                      {selectedStaff.branchName || 'Not configured'}
                      {selectedStaff.accountType ? ` (${selectedStaff.accountType})` : ''}
                    </div>
                  </div>
                  <div>
                    <span className="text-slate-400">Verification:</span>
                    <div>
                      {selectedStaff.bankName || selectedStaff.accountNumberMasked || selectedStaff.ifsc
                        ? `${selectedStaff.bankVerificationStatus || 'Pending'}${
                            selectedStaff.verifiedBy ? ` by ${selectedStaff.verifiedBy}` : ''
                          }`
                        : 'Not configured'}
                    </div>
                  </div>
                </div>

                {(() => {
                  const staffPendingReq = pendingBankRequests.find((r) => r.staffId === selectedStaff.id);
                  if (!staffPendingReq) return null;
                  async function handleBulkDownloadResumesZip() {
    if (!isManagement || filteredStaff.length === 0 || bulkDownloadingResumes) return;

    setBulkDownloadingResumes(true);
    setBulkResumeProgress({ done: 0, total: filteredStaff.length });
    try {
      const allCvDocs = await listAllStaffDocumentsByTypes(['CV_ATTACHMENT', 'CV_SIGNATURE']).catch(
        () => [] as StaffDocument[]
      );

      const attachmentsByStaff = new Map<string, StaffDocument[]>();
      const signatureByStaff = new Map<string, StaffDocument>();

      for (const doc of allCvDocs) {
        if (doc.documentType === 'CV_ATTACHMENT') {
          const list = attachmentsByStaff.get(doc.staffId) ?? [];
          list.push(doc);
          attachmentsByStaff.set(doc.staffId, list);
        } else if (doc.documentType === 'CV_SIGNATURE' && !signatureByStaff.has(doc.staffId)) {
          signatureByStaff.set(doc.staffId, doc);
        }
      }

      const items = filteredStaff.map((staff) => ({
        staff,
        documents: attachmentsByStaff.get(staff.id) ?? [],
        signatureDoc: signatureByStaff.get(staff.id) ?? null,
      }));

      const zipBlob = await generateBulkResumesZip(
        items,
        downloadStaffDocumentBytes,
        (done, total) => setBulkResumeProgress({ done, total })
      );

      const url = URL.createObjectURL(zipBlob);
      const link = document.createElement('a');
      link.href = url;
      link.download = getBulkResumesZipFileName();
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to generate bulk resumes ZIP.');
    } finally {
      setBulkDownloadingResumes(false);
      setBulkResumeProgress(null);
    }
  }

  return (
                    <div className="mt-3 p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-[11px] font-semibold text-amber-900 dark:text-amber-200">
                          Pending Bank Update Request
                        </div>
                        {isManagement && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={reviewingBankReqId === staffPendingReq.id}
                              onClick={() => handleReviewBankRequest(staffPendingReq, 'APPROVE')}
                              className="px-2 py-1 text-[11px] font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded disabled:opacity-50"
                            >
                              {reviewingBankReqId === staffPendingReq.id ? 'Saving...' : 'Approve & Apply'}
                            </button>
                            <button
                              type="button"
                              disabled={reviewingBankReqId === staffPendingReq.id}
                              onClick={() => handleReviewBankRequest(staffPendingReq, 'REJECT')}
                              className="px-2 py-1 text-[11px] font-semibold text-red-700 dark:text-red-300 bg-white dark:bg-slate-900 border border-red-200 dark:border-red-800 hover:bg-red-50 rounded disabled:opacity-50"
                            >
                              Reject
                            </button>
                          </div>
                        )}
                      </div>
                      <div className="text-[11px] text-amber-800 dark:text-amber-300">
                        {staffPendingReq.accountHolderName} · {staffPendingReq.bankName} ·{' '}
                        <span className="font-mono">{staffPendingReq.accountNumberMasked}</span> ·{' '}
                        <span className="font-mono">{staffPendingReq.ifsc}</span> ({staffPendingReq.accountType})
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Salary Revisions History */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5 text-slate-400" />
                    <span>Salary Revision History</span>
                  </div>
                  <button
                    onClick={() => {
                      setNewSalary(selectedStaff.monthlySalary);
                      setSalaryEffectiveDate(new Date().toISOString().split('T')[0]);
                      setSalaryReason('');
                      setSalaryError(null);
                      setIsSalaryModalOpen(true);
                    }}
                    className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    + Record Salary Revision
                  </button>
                </div>

                <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                  <table className="w-full text-left">
                    <thead className="bg-slate-50 dark:bg-slate-800 text-slate-400 text-[11px]">
                      <tr>
                        <th className="py-2 px-3">Effective Date</th>
                        <th className="py-2 px-3">Monthly Salary</th>
                        <th className="py-2 px-3">Reason</th>
                        <th className="py-2 px-3">Authorized By</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {salaryHistory.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="py-3 px-3 text-slate-400 text-center">
                            No previous salary revisions recorded.
                          </td>
                        </tr>
                      ) : (
                        salaryHistory.map((h) => (
                          <tr key={h.id}>
                            <td className="py-2 px-3 font-mono">{formatKolkataDate(h.effectiveFrom)}</td>
                            <td className="py-2 px-3 font-semibold tabular-nums">
                              {formatIndianCurrency(h.monthlySalary)}
                            </td>
                            <td className="py-2 px-3">{h.reason}</td>
                            <td className="py-2 px-3 text-slate-400 font-mono text-[11px]">{h.changedBy}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Resume / CV & Supporting Documents (Max 6) */}
              <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
                <StaffCvAndDocsPanel
                  staff={selectedStaff}
                  uploaderEmail={userProfile?.email || 'hr@topclues.in'}
                  canDownloadMergedPdf={isManagement}
                  onCvSaved={(savedCv) => {
                    setSelectedStaff((prev) => (prev ? { ...prev, cvData: savedCv } : prev));
                    setStaffList((prev) =>
                      prev.map((s) => (s.id === selectedStaff.id ? { ...s, cvData: savedCv } : s))
                    );
                  }}
                />
              </div>
            </div>

            <div className="px-6 py-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap justify-end gap-2">
              {selectedStaff.status === 'Active' && (
                <button
                  onClick={() => {
                    setIsDetailModalOpen(false);
                    setResignationStaff(selectedStaff);
                    setResignationDate(new Date().toISOString().slice(0, 10));
                    setResignationReason('');
                    setResignationError(null);
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100"
                >
                  <FileWarning className="w-3.5 h-3.5" />
                  <span>Raise Resignation</span>
                </button>
              )}
              <button
                onClick={() => {
                  setIsDetailModalOpen(false);
                  setEditingStaff(selectedStaff);
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-lg hover:bg-indigo-100"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Edit Staff</span>
              </button>
              <button
                onClick={() => setIsDetailModalOpen(false)}
                className="px-4 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded-lg hover:bg-slate-200"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* BANK REVEAL AUDITED WORKFLOW MODAL */}
      {isBankRevealModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Protected Bank Account Reveal
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Banking data access is strictly monitored under compliance policy. Please provide a mandatory business justification to decrypt full account details.
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Reason for Access *
              </label>
              <textarea
                required
                rows={2}
                placeholder="e.g. Bank payout reconciliation / NEFT discrepancy investigation"
                value={bankRevealReason}
                onChange={(e) => setBankRevealReason(e.target.value)}
                className="w-full text-xs px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setIsBankRevealModalOpen(false)}
                className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  handleRevealBankDetails();
                  setIsBankRevealModalOpen(false);
                }}
                disabled={!bankRevealReason.trim()}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
              >
                Confirm & Record Audit Log
              </button>
            </div>
          </div>
        </div>
      )}

      {/* RECORD SALARY REVISION MODAL */}
      {isSalaryModalOpen && selectedStaff && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Record Compensation Revision for {selectedStaff.fullName}
            </h3>
            <p className="text-xs text-slate-500">
              Revising salary will update future payroll periods. Historical finalized periods will remain unchanged.
            </p>

            {salaryError && (
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                {salaryError}
              </div>
            )}

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  New Monthly Salary (INR / ₹) *
                </label>
                <DecimalInput
                  required
                  value={newSalary}
                  onChange={setNewSalary}
                  placeholder="e.g. 45000"
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-semibold"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Effective From Date *
                </label>
                <input
                  type="date"
                  required
                  value={salaryEffectiveDate}
                  onChange={(e) => setSalaryEffectiveDate(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Reason for Revision *
                </label>
                <textarea
                  rows={2}
                  placeholder="e.g. Annual appraisal hike / Role promotion"
                  value={salaryReason}
                  onChange={(e) => setSalaryReason(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setIsSalaryModalOpen(false)}
                className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Cancel
              </button>
              <button
                onClick={handleSalaryRevision}
                disabled={salarySaving}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
              >
                {salarySaving ? 'Saving...' : 'Save Revision & Log'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SOFT DEACTIVATION MODAL */}
      {isDeactivateModalOpen && selectedStaff && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <h3 className="text-sm font-bold text-red-600">
              Deactivate Staff Member ({selectedStaff.fullName})
            </h3>
            <p className="text-xs text-slate-500">
              This will perform a compliant soft deactivation. The employee will lose portal access immediately, but all past payroll records, salary slips, and audit logs are permanently preserved.
            </p>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Leaving Date *
                </label>
                <input
                  type="date"
                  value={leavingDate}
                  onChange={(e) => setLeavingDate(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Reason for Separation (Optional)
                </label>
                <textarea
                  rows={2}
                  placeholder="e.g. Voluntary resignation / Contract ended"
                  value={deactivateReason}
                  onChange={(e) => setDeactivateReason(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setIsDeactivateModalOpen(false)}
                className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Cancel
              </button>
              <button
                onClick={handleSoftDeactivate}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700"
              >
                Confirm Soft Deactivation
              </button>
            </div>
          </div>
        </div>
      )}
      {/* STAFF EDIT MODAL */}
      {editingStaff && (
        <StaffEditModal
          staff={editingStaff}
          allStaff={staffList}
          departments={departments}
          onClose={() => setEditingStaff(null)}
          onSaved={loadStaff}
        />
      )}

      {/* REJOIN MODAL */}
      {rejoiningStaff && (
        <RejoinStaffModal
          staff={rejoiningStaff}
          onClose={() => setRejoiningStaff(null)}
          onSaved={loadStaff}
        />
      )}

      {/* RESIGNATION SUBMISSION MODAL */}
      {resignationStaff && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Raise Resignation — {resignationStaff.fullName}
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                The request will go to HR first, then to the CEO for final approval. Portal access is revoked when the CEO approves.
              </p>
            </div>

            {resignationError && (
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                {resignationError}
              </div>
            )}

            <form onSubmit={handleSubmitResignation} className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Last Working Date *
                </label>
                <input
                  type="date"
                  required
                  min={new Date().toISOString().slice(0, 10)}
                  value={resignationDate}
                  onChange={(e) => setResignationDate(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Resignation Reason *
                </label>
                <textarea
                  rows={3}
                  required
                  value={resignationReason}
                  onChange={(e) => setResignationReason(e.target.value)}
                  placeholder="e.g. Better opportunity / relocation"
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setResignationStaff(null)}
                  className="px-3.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={resignationSaving || !resignationReason.trim()}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg disabled:opacity-50"
                >
                  <FileWarning className="w-3.5 h-3.5" />
                  <span>{resignationSaving ? 'Submitting...' : 'Submit for HR Review'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MANAGE DEPARTMENTS MODAL (SUPER ADMIN) */}
      {isDeptModalOpen && isSuperAdmin && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg space-y-2">
            <div className="flex justify-end">
              <button
                onClick={() => setIsDeptModalOpen(false)}
                className="p-1.5 rounded-lg bg-white dark:bg-slate-900 text-slate-500 hover:text-slate-800 border border-slate-200 dark:border-slate-700 shadow"
                aria-label="Close department manager"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <DepartmentManagementPanel
              onDepartmentsChanged={(next) => {
                setDepartments(next);
                loadStaff();
              }}
            />
          </div>
        </div>
      )}

      {/* EDIT / MODIFY BANK DETAILS MODAL (SUPER ADMIN & HR) */}
      {isBankEditModalOpen && selectedStaff && isManagement && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {selectedStaff.bankName ? 'Edit Bank Details' : 'Add Bank Details'}
                </h3>
                <p className="text-xs text-slate-500">
                  {selectedStaff.fullName} · {selectedStaff.employeeCode}
                </p>
              </div>
              <button
                onClick={() => setIsBankEditModalOpen(false)}
                className="text-slate-400 hover:text-slate-600"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {bankEditError && (
              <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                {bankEditError}
              </div>
            )}

            <form onSubmit={handleSaveBankDetails} className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Account Holder Name (As per Bank Passbook) *
                </label>
                <input
                  type="text"
                  required
                  value={bankEditForm.accountHolderName}
                  onChange={(e) =>
                    setBankEditForm({ ...bankEditForm, accountHolderName: e.target.value })
                  }
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Bank Name *
                </label>
                <input
                  type="text"
                  required
                  value={bankEditForm.bankName}
                  onChange={(e) => setBankEditForm({ ...bankEditForm, bankName: e.target.value })}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Account Number (As per Bank Passbook) {selectedStaff.accountNumberMasked ? '(leave blank to keep existing)' : '*'}
                </label>
                <input
                  type="text"
                  required={!selectedStaff.accountNumberMasked}
                  placeholder={selectedStaff.accountNumberMasked || 'Enter full account number'}
                  value={bankEditForm.accountNumber}
                  onChange={(e) =>
                    setBankEditForm({ ...bankEditForm, accountNumber: e.target.value })
                  }
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    IFSC Code *
                  </label>
                  <input
                    type="text"
                    required
                    value={bankEditForm.ifsc}
                    onChange={(e) =>
                      setBankEditForm({ ...bankEditForm, ifsc: e.target.value.toUpperCase() })
                    }
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Branch Name
                  </label>
                  <input
                    type="text"
                    value={bankEditForm.branchName}
                    onChange={(e) =>
                      setBankEditForm({ ...bankEditForm, branchName: e.target.value })
                    }
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Account Type
                  </label>
                  <select
                    value={bankEditForm.accountType}
                    onChange={(e) =>
                      setBankEditForm({
                        ...bankEditForm,
                        accountType: e.target.value as BankAccountType,
                      })
                    }
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  >
                    <option value="Savings">Savings</option>
                    <option value="Current">Current</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Verification Status
                  </label>
                  <select
                    value={bankEditForm.bankVerificationStatus}
                    onChange={(e) =>
                      setBankEditForm({
                        ...bankEditForm,
                        bankVerificationStatus: e.target.value as BankVerificationStatus,
                      })
                    }
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  >
                    <option value="Verified">Verified</option>
                    <option value="Pending">Pending</option>
                    <option value="Rejected">Rejected</option>
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsBankEditModalOpen(false)}
                  className="px-3.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={bankEditSaving}
                  className="px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
                >
                  {bankEditSaving ? 'Saving...' : 'Save Bank Details'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
