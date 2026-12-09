/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Banknote, Camera, ShieldCheck } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { DocumentList } from '../../components/staff/DocumentList';
import { formatTime12h } from '../../components/staff/ShiftTimePicker';
import { listStaffDocuments, uploadStaffProfilePhoto } from '../../lib/api';
import { formatIndianCurrency, formatKolkataDate } from '../../lib/payrollCalculator';
import { useAuth } from '../../lib/authContext';
import type { StaffDocument } from '../../types';

interface StaffProfilePageProps {
  onOpenBankDetails?: () => void;
}

export const StaffProfilePage: React.FC<StaffProfilePageProps> = ({ onOpenBankDetails }) => {
  const { staffProfile, userProfile, refreshStaffProfile } = useAuth();
  const [documents, setDocuments] = useState<StaffDocument[]>([]);
  const [uploadingPhoto, setUploadingPhoto] = useState<boolean>(false);
  const [photoError, setPhotoError] = useState<string>('');
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !staffProfile?.id) return;
    if (!file.type.startsWith('image/')) {
      setPhotoError('Please select a valid image file (JPG, PNG, WebP).');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setPhotoError('Photo size must be 5 MB or less.');
      return;
    }
    setPhotoError('');
    setUploadingPhoto(true);
    try {
      await uploadStaffProfilePhoto(staffProfile.id, file);
      await refreshStaffProfile();
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : 'Failed to upload profile photo.');
    } finally {
      setUploadingPhoto(false);
      if (photoInputRef.current) photoInputRef.current.value = '';
    }
  }

  useEffect(() => {
    if (!staffProfile?.id) return;
    listStaffDocuments(staffProfile.id)
      .then(setDocuments)
      .catch(() => setDocuments([]));
  }, [staffProfile?.id]);

  return (
    <div className="space-y-6">
      <div className="pb-2 border-b border-slate-200 dark:border-slate-800">
        <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          My Employee Profile
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Verified employment master record maintained by Topclues Solutions Human Resources.
        </p>
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-4">
            <div className="relative w-16 h-16 rounded-2xl overflow-hidden bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 font-bold text-xl flex items-center justify-center border border-slate-200 dark:border-slate-700 shrink-0">
              {staffProfile?.profilePhotoUrl ? (
                <img
                  src={staffProfile.profilePhotoUrl}
                  alt={staffProfile.fullName || 'Employee'}
                  className="w-full h-full object-cover"
                />
              ) : staffProfile?.fullName ? (
                staffProfile.fullName
                  .split(' ')
                  .map((n) => n[0])
                  .slice(0, 2)
                  .join('')
              ) : (
                'TC'
              )}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  {staffProfile?.fullName || userProfile?.displayName}
                </h2>
                <span className="px-2 py-0.5 rounded text-[11px] font-mono bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                  {staffProfile?.status || 'Active'}
                </span>
              </div>
              <div className="text-xs text-slate-400 font-mono mt-0.5">
                Code: {staffProfile?.employeeCode || '-'} · {staffProfile?.designation || 'Staff'}
              </div>
              <div className="text-[11px] text-slate-400 mt-1">
                Official profile photo (smiling, Topclues T-shirt)
              </div>
            </div>
          </div>

          <div className="flex flex-col items-end gap-1">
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
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              <Camera className="w-3.5 h-3.5" />
              {uploadingPhoto ? 'Uploading...' : staffProfile?.profilePhotoUrl ? 'Change Photo' : 'Upload Photo'}
            </button>
            {photoError && <span className="text-[11px] text-rose-600">{photoError}</span>}
          </div>
        </div>

        {/* Master Details Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-1">
            <span className="text-slate-400">Department</span>
            <div className="font-semibold text-slate-900 dark:text-slate-100">{staffProfile?.department || 'General'}</div>
          </div>

          <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-1">
            <span className="text-slate-400">Designation</span>
            <div className="font-semibold text-slate-900 dark:text-slate-100">{staffProfile?.designation || 'Staff'}</div>
          </div>

          <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-1">
            <span className="text-slate-400">Official Google Login Email</span>
            <div className="font-mono text-slate-900 dark:text-slate-100">{staffProfile?.googleEmail || userProfile?.email}</div>
          </div>

          <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-1">
            <span className="text-slate-400">Personal Email</span>
            <div className="font-mono text-slate-900 dark:text-slate-100">{staffProfile?.personalEmail || 'Not configured'}</div>
          </div>

          <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-1">
            <span className="text-slate-400">Contact Number</span>
            <div className="text-slate-900 dark:text-slate-100">{staffProfile?.mobile || '+91 98201 11223'}</div>
          </div>

          <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-1">
            <span className="text-slate-400">Reporting Manager</span>
            <div className="text-slate-900 dark:text-slate-100">{staffProfile?.reportingManager || 'Management'}</div>
          </div>

          <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-1">
            <span className="text-slate-400">Date of Joining</span>
            <div className="text-slate-900 dark:text-slate-100">
              {formatKolkataDate(staffProfile?.dateOfJoining || '')}
            </div>
          </div>

          <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-1">
            <span className="text-slate-400">Employment Type</span>
            <div className="text-slate-900 dark:text-slate-100">{staffProfile?.employmentType || 'Full-Time'}</div>
          </div>

          <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-1">
            <span className="text-slate-400">Work Location</span>
            <div className="text-slate-900 dark:text-slate-100">{staffProfile?.workLocation || 'Bengaluru HQ'}</div>
          </div>

          <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-1">
            <span className="text-slate-400">Assigned Shift Timing</span>
            <div className="font-mono text-slate-900 dark:text-slate-100">
              {formatTime12h(staffProfile?.shiftStartTime)} – {formatTime12h(staffProfile?.shiftEndTime)}
            </div>
          </div>

          <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-1">
            <span className="text-slate-400">Daily Break Timing</span>
            <div className="font-mono text-slate-900 dark:text-slate-100">
              {(staffProfile?.breakMinutes ?? 45) === 60
                ? '1 hour (60 min)'
                : `${staffProfile?.breakMinutes ?? 45} min`}
            </div>
            <div className="text-[11px] text-slate-400">
              Extra break deducted at ₹50/hr
            </div>
          </div>

          {staffProfile?.rejoinedDate && (
            <div className="p-4 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 space-y-1">
              <span className="text-emerald-700 dark:text-emerald-300">Rejoined On</span>
              <div className="font-semibold text-emerald-800 dark:text-emerald-200">
                {formatKolkataDate(staffProfile.rejoinedDate)}
              </div>
            </div>
          )}

          {staffProfile?.leavingDate && (
            <div className="p-4 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 space-y-1">
              <span className="text-amber-700 dark:text-amber-300">Leaving Date</span>
              <div className="font-semibold text-amber-800 dark:text-amber-200">
                {formatKolkataDate(staffProfile.leavingDate)}
              </div>
              {staffProfile.leavingReason && (
                <div className="text-[11px] text-amber-700 dark:text-amber-300">{staffProfile.leavingReason}</div>
              )}
            </div>
          )}

          <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-1">
            <span className="text-slate-400">Current Monthly Base Compensation</span>
            <div className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              {formatIndianCurrency(staffProfile?.monthlySalary || 0)}
            </div>
          </div>
        </div>

        {/* Bank Details Section */}
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Banknote className="w-4 h-4 text-indigo-600" />
              <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Bank Account Details
              </h3>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-semibold inline-flex items-center gap-1 ${
                  staffProfile?.bankVerificationStatus === 'Verified'
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                    : staffProfile?.bankVerificationStatus === 'Rejected'
                    ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                    : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                }`}
              >
                <ShieldCheck className="w-3 h-3" />
                {staffProfile?.bankVerificationStatus || 'Pending'}
              </span>
            </div>
            {onOpenBankDetails && (
              <button
                type="button"
                onClick={onOpenBankDetails}
                className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
              >
                Manage Bank Details
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 text-xs">
            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-1">
              <span className="text-slate-400">Account Holder Name</span>
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                {staffProfile?.accountHolderName || staffProfile?.fullName || 'Not configured'}
              </div>
            </div>

            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-1">
              <span className="text-slate-400">Bank Name</span>
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                {staffProfile?.bankName || 'Not configured'}
              </div>
            </div>

            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-1">
              <span className="text-slate-400">Account Number</span>
              <div className="font-mono text-slate-900 dark:text-slate-100">
                {staffProfile?.accountNumberMasked || 'Not configured'}
              </div>
            </div>

            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-1">
              <span className="text-slate-400">IFSC Code</span>
              <div className="font-mono text-slate-900 dark:text-slate-100">
                {staffProfile?.ifsc || 'Not configured'}
              </div>
            </div>

            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-1">
              <span className="text-slate-400">Branch Name</span>
              <div className="text-slate-900 dark:text-slate-100">
                {staffProfile?.branchName || 'Not configured'}
              </div>
            </div>

            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-1">
              <span className="text-slate-400">Account Type</span>
              <div className="text-slate-900 dark:text-slate-100">
                {staffProfile?.accountType || 'Not configured'}
              </div>
            </div>
          </div>
        </div>

        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
          <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            My Employment Documents (Offer Letters & Letters)
          </h3>
          <DocumentList documents={documents} />
        </div>

        <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/30 border border-slate-200 dark:border-slate-800 text-xs text-slate-500">
          Note: In compliance with company governance, employee codes, roles, and salary revisions are locked from direct client modification. Contact Topclues Solutions HR for updates.
        </div>
      </div>
    </div>
  );
};
