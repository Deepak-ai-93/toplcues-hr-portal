import { Camera, Save, X } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { EmploymentType, STAFF_DEPARTMENTS, StaffDocument, StaffProfile } from '../../types';
import { addSalaryHistory, getConfiguredDepartments, listStaffDocuments, updateStaff, uploadStaffProfilePhoto } from '../../lib/api';
import { logAuditEvent } from '../../lib/auditLogger';
import { useAuth } from '../../lib/authContext';
import { DecimalInput } from '../DecimalInput';
import { DocumentList } from './DocumentList';
import { DocumentUpload } from './DocumentUpload';
import { ShiftTimePicker } from './ShiftTimePicker';
import { StaffAvatar } from './StaffAvatar';

interface StaffEditModalProps {
  staff: StaffProfile;
  allStaff: StaffProfile[];
  departments?: string[];
  onClose: () => void;
  onSaved: () => void;
}

const inputClass =
  'w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100';

export const StaffEditModal: React.FC<StaffEditModalProps> = ({
  staff,
  allStaff,
  departments: propDepartments,
  onClose,
  onSaved,
}) => {
  const { userProfile, role } = useAuth();
  const canEditSalary = role === 'SUPER_ADMIN' || role === 'HR';
  const [departments, setDepartments] = useState<string[]>(
    propDepartments && propDepartments.length > 0 ? propDepartments : [...STAFF_DEPARTMENTS]
  );
  const [photoUrl, setPhotoUrl] = useState<string>(staff.profilePhotoUrl || '');
  const [uploadingPhoto, setUploadingPhoto] = useState<boolean>(false);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrors(['Please select a valid image file (JPG, PNG, WebP).']);
      return;
    }
    setUploadingPhoto(true);
    try {
      const url = await uploadStaffProfilePhoto(staff.id, file);
      setPhotoUrl(url);
      onSaved();
    } catch (err) {
      setErrors([err instanceof Error ? err.message : 'Failed to upload profile photo.']);
    } finally {
      setUploadingPhoto(false);
      if (photoInputRef.current) photoInputRef.current.value = '';
    }
  }

  useEffect(() => {
    if (propDepartments && propDepartments.length > 0) {
      setDepartments(propDepartments);
      return;
    }
    getConfiguredDepartments().then(setDepartments).catch(() => {});
  }, [propDepartments]);
  const [form, setForm] = useState({
    employeeCode: staff.employeeCode,
    fullName: staff.fullName,
    googleEmail: staff.googleEmail,
    personalEmail: staff.personalEmail || '',
    mobile: staff.mobile || '',
    department: staff.department,
    designation: staff.designation,
    reportingManager: staff.reportingManager || '',
    dateOfJoining: (staff.dateOfJoining || '').slice(0, 10),
    employmentType: staff.employmentType,
    workLocation: staff.workLocation,
    shiftStartTime: staff.shiftStartTime || '09:00',
    shiftEndTime: staff.shiftEndTime || '17:00',
    breakMinutes: staff.breakMinutes ?? 45,
    monthlySalary: staff.monthlySalary ?? 0,
    salaryEffectiveDate: (staff.salaryEffectiveDate || '').slice(0, 10) || new Date().toISOString().slice(0, 10),
    notes: staff.notes || '',
  });
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [documents, setDocuments] = useState<StaffDocument[]>([]);

  useEffect(() => {
    listStaffDocuments(staff.id)
      .then(setDocuments)
      .catch(() => setDocuments([]));
  }, [staff.id]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const nextErrors: string[] = [];

    if (!form.employeeCode.trim()) nextErrors.push('Employee Code is required.');
    if (!form.fullName.trim()) nextErrors.push('Full Legal Name is required.');
    if (!form.googleEmail.trim() || !form.googleEmail.includes('@')) {
      nextErrors.push('A valid Google Email is required.');
    }
    if (!form.dateOfJoining) nextErrors.push('Date of Joining is required.');
    if (!form.department || !departments.includes(form.department)) {
      nextErrors.push('Please select a valid Department.');
    }
    if (!form.workLocation.trim()) nextErrors.push('Work Location is required.');

    const salaryChanged = canEditSalary && form.monthlySalary !== staff.monthlySalary;
    const effectiveDateChanged =
      canEditSalary && form.salaryEffectiveDate !== (staff.salaryEffectiveDate || '').slice(0, 10);
    if (canEditSalary && (!Number.isFinite(form.monthlySalary) || form.monthlySalary <= 0)) {
      nextErrors.push('Monthly salary must be greater than zero.');
    }
    if (canEditSalary && !form.salaryEffectiveDate) {
      nextErrors.push('Salary effective date is required.');
    }

    const otherStaff = allStaff.filter((member) => member.id !== staff.id);
    if (
      otherStaff.some(
        (member) =>
          member.employeeCode.trim().toLowerCase() === form.employeeCode.trim().toLowerCase()
      )
    ) {
      nextErrors.push(`Employee code "${form.employeeCode}" already exists.`);
    }
    if (
      otherStaff.some(
        (member) =>
          member.googleEmail.trim().toLowerCase() === form.googleEmail.trim().toLowerCase()
      )
    ) {
      nextErrors.push(`Google email "${form.googleEmail}" is already registered.`);
    }

    if (nextErrors.length > 0) {
      setErrors(nextErrors);
      return;
    }

    setErrors([]);
    setSaving(true);
    try {
      await updateStaff(staff.id, {
        employeeCode: form.employeeCode.trim(),
        fullName: form.fullName.trim(),
        googleEmail: form.googleEmail.trim().toLowerCase(),
        personalEmail: form.personalEmail.trim(),
        mobile: form.mobile.trim(),
        department: form.department,
        designation: form.designation.trim() || 'Staff Member',
        reportingManager: form.reportingManager.trim(),
        dateOfJoining: form.dateOfJoining,
        employmentType: form.employmentType as EmploymentType,
        workLocation: form.workLocation.trim(),
        shiftStartTime: form.shiftStartTime || '09:00',
        shiftEndTime: form.shiftEndTime || '17:00',
        breakMinutes: Number(form.breakMinutes) || 45,
        ...(canEditSalary
          ? {
              ...(salaryChanged ? { monthlySalary: form.monthlySalary } : {}),
              salaryEffectiveDate: form.salaryEffectiveDate,
            }
          : {}),
        notes: form.notes.trim(),
        updatedAt: new Date().toISOString(),
      });

      if (salaryChanged) {
        await addSalaryHistory({
          id: `sal_${Date.now()}`,
          staffId: staff.id,
          monthlySalary: form.monthlySalary,
          effectiveFrom: form.salaryEffectiveDate,
          changedBy: userProfile?.email || 'hr@topclues.in',
          changedAt: new Date().toISOString(),
          reason: 'Updated via Edit Staff form',
        });
      }

      await logAuditEvent({
        actorUid: userProfile?.uid || 'HR',
        actorEmail: userProfile?.email || 'hr@topclues.in',
        actorRole: role || 'HR',
        action: 'EDIT_STAFF',
        entityType: 'STAFF',
        entityId: staff.id,
        details: {
          employeeCode: form.employeeCode.trim(),
          fullName: form.fullName.trim(),
          googleEmail: form.googleEmail.trim().toLowerCase(),
          department: form.department,
          designation: form.designation.trim(),
          breakMinutes: Number(form.breakMinutes) || 45,
          ...(salaryChanged
            ? {
                oldSalary: staff.monthlySalary,
                newSalary: form.monthlySalary,
                salaryEffectiveDate: form.salaryEffectiveDate,
              }
            : effectiveDateChanged
            ? {
                salaryEffectiveDate: form.salaryEffectiveDate,
              }
            : {}),
        },
      });

      onSaved();
      onClose();
    } catch (err) {
      setErrors([err instanceof Error ? err.message : 'Failed to update staff member.']);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 w-full max-w-2xl rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl my-8">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">Edit Staff Member</h2>
            <p className="text-xs text-slate-500">
              {staff.fullName} · {staff.employeeCode}
            </p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600" aria-label="Close">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5 max-h-[75dvh] overflow-y-auto">
          {errors.length > 0 && (
            <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 space-y-1">
              {errors.map((error) => (
                <div key={error}>• {error}</div>
              ))}
            </div>
          )}

          <div className="flex items-center justify-between gap-4 p-3 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-3">
              <StaffAvatar staff={staff} photoUrlOverride={photoUrl} size="md" />
              <div className="text-xs">
                <div className="font-semibold text-slate-800 dark:text-slate-200">Profile Photo</div>
                <div className="text-[11px] text-slate-500">Smiling, professional photo in Topclues T-shirt</div>
              </div>
            </div>
            <div>
              <input
                ref={photoInputRef}
                type="file"
                accept="image/*"
                onChange={handlePhotoUpload}
                className="hidden"
              />
              <button
                type="button"
                disabled={uploadingPhoto}
                onClick={() => photoInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                <Camera className="w-3.5 h-3.5" />
                {uploadingPhoto ? 'Uploading...' : photoUrl ? 'Change Photo' : 'Upload Photo'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">Employee Code *</label>
              <input
                type="text"
                required
                value={form.employeeCode}
                onChange={(e) => setForm({ ...form, employeeCode: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">Full Legal Name *</label>
              <input
                type="text"
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">Google Email *</label>
              <input
                type="email"
                required
                value={form.googleEmail}
                onChange={(e) => setForm({ ...form, googleEmail: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">Personal Email</label>
              <input
                type="email"
                value={form.personalEmail}
                onChange={(e) => setForm({ ...form, personalEmail: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">Mobile</label>
              <input
                type="text"
                value={form.mobile}
                onChange={(e) => setForm({ ...form, mobile: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">Department *</label>
              <select
                required
                value={departments.includes(form.department) ? form.department : ''}
                onChange={(e) => setForm({ ...form, department: e.target.value })}
                className={inputClass}
              >
                {!departments.includes(form.department) && (
                  <option value="" disabled>
                    Select Department
                  </option>
                )}
                {departments.map((department) => (
                  <option key={department} value={department}>
                    {department}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">Designation *</label>
              <input
                type="text"
                value={form.designation}
                onChange={(e) => setForm({ ...form, designation: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">Reporting Manager</label>
              <input
                type="text"
                value={form.reportingManager}
                onChange={(e) => setForm({ ...form, reportingManager: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">Date of Joining *</label>
              <input
                type="date"
                required
                value={form.dateOfJoining}
                onChange={(e) => setForm({ ...form, dateOfJoining: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">Employment Type</label>
              <select
                value={form.employmentType}
                onChange={(e) => setForm({ ...form, employmentType: e.target.value as EmploymentType })}
                className={inputClass}
              >
                {['Full-Time', 'Part-Time', 'Contract', 'Intern'].map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">Work Location *</label>
              <input
                type="text"
                required
                value={form.workLocation}
                onChange={(e) => setForm({ ...form, workLocation: e.target.value })}
                className={inputClass}
              />
            </div>
            <ShiftTimePicker
              label="Shift Start Time *"
              value={form.shiftStartTime}
              onChange={(val) => setForm({ ...form, shiftStartTime: val })}
            />
            <ShiftTimePicker
              label="Shift End Time *"
              value={form.shiftEndTime}
              onChange={(val) => setForm({ ...form, shiftEndTime: val })}
            />
            <div>
              <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">
                Daily Break Timing
              </label>
              <select
                value={form.breakMinutes}
                onChange={(e) => setForm({ ...form, breakMinutes: Number(e.target.value) })}
                className={inputClass}
              >
                <option value={15}>15 min</option>
                <option value={30}>30 min</option>
                <option value={45}>45 min</option>
                <option value={60}>1 hour (60 min)</option>
                {![15, 30, 45, 60].includes(Number(form.breakMinutes)) && (
                  <option value={form.breakMinutes}>{form.breakMinutes} min</option>
                )}
              </select>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Extra break beyond this is deducted at ₹50/hr.
              </p>
            </div>
            {canEditSalary && (
              <div>
                <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">
                  Monthly Salary (INR / ₹) *
                </label>
                <DecimalInput
                  required
                  value={form.monthlySalary}
                  onChange={(monthlySalary) => setForm({ ...form, monthlySalary })}
                  placeholder="e.g. 40000"
                  className={`${inputClass} font-semibold`}
                />
              </div>
            )}
            {canEditSalary && (
              <div>
                <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">
                  Salary Effective Date *
                </label>
                <input
                  type="date"
                  required
                  value={form.salaryEffectiveDate}
                  onChange={(e) => setForm({ ...form, salaryEffectiveDate: e.target.value })}
                  className={inputClass}
                />
              </div>
            )}
            <div className="sm:col-span-2">
              <label className="block text-slate-700 dark:text-slate-300 font-medium mb-1">Notes</label>
              <textarea
                rows={2}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                className={inputClass}
              />
            </div>
          </div>

          <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3">
            <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              Offer Letter & Staff Documents
            </h4>
            {role === 'HR' ? (
              <DocumentUpload
                staffId={staff.id}
                documentType="OFFER_LETTER"
                uploadedBy={userProfile?.email || 'HR'}
                label="Upload Offer Letter (PDF, DOC, PNG/JPG, max 5MB)"
                onUploaded={(doc) => setDocuments((prev) => [doc, ...prev])}
              />
            ) : (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Documents are uploaded by HR. You can view and download uploaded files below.
              </p>
            )}
            <DocumentList
              documents={documents}
              canDelete={role === 'HR'}
              onDeleted={(id) => setDocuments((prev) => prev.filter((d) => d.id !== id))}
            />
          </div>

          {/* Bank Account Details Summary */}
          <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between">
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Bank Account Details
              </div>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                  staff.bankVerificationStatus === 'Verified'
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                    : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                }`}
              >
                {staff.bankName || staff.accountNumberMasked || staff.ifsc
                  ? staff.bankVerificationStatus || 'Pending'
                  : 'Not Configured'}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-slate-600 dark:text-slate-300">
              <div>
                <span className="text-slate-400">Account Holder: </span>
                <span className="font-medium">{staff.accountHolderName || 'Not configured'}</span>
              </div>
              <div>
                <span className="text-slate-400">Bank Name: </span>
                <span className="font-medium">{staff.bankName || 'Not configured'}</span>
              </div>
              <div>
                <span className="text-slate-400">Account Number: </span>
                <span className="font-mono">{staff.accountNumberMasked || 'Not configured'}</span>
              </div>
              <div>
                <span className="text-slate-400">IFSC Code: </span>
                <span className="font-mono">{staff.ifsc || 'Not configured'}</span>
              </div>
              <div className="sm:col-span-2">
                <span className="text-slate-400">Branch &amp; Type: </span>
                <span>
                  {staff.branchName || 'Not configured'}
                  {staff.accountType ? ` (${staff.accountType})` : ''}
                </span>
              </div>
            </div>
          </div>

          <div className="text-[11px] text-slate-500">
            {canEditSalary
              ? 'Direct salary edits are audited in salary history. Bank details can be edited from the Staff Details modal or employee bank-change flow.'
              : 'Salary changes use the audited Salary Revision flow. Bank details can be edited from the Staff Details modal or employee bank-change flow.'}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving...' : 'Save Changes'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
