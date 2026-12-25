/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Camera, CheckCircle2, Loader2, ScanFace, Trash2, X } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import {
  deleteStaffFaceProfile,
  enrollStaffFaceProfile,
  uploadAttendanceSelfie,
} from '../../lib/api';
import {
  compressSelfieToJpeg,
  ensureFaceModelsLoaded,
  extractFaceDescriptor,
} from '../../lib/faceRecognition';
import type { StaffProfile } from '../../types';

interface FaceEnrollmentModalProps {
  staff: StaffProfile;
  alreadyEnrolled: boolean;
  onClose: () => void;
  onSaved: () => void;
}

const ANGLES = ['Look straight at camera', 'Turn head slightly left', 'Turn head slightly right'];

export const FaceEnrollmentModal: React.FC<FaceEnrollmentModalProps> = ({
  staff,
  alreadyEnrolled,
  onClose,
  onSaved,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [modelsReady, setModelsReady] = useState(false);
  const [descriptors, setDescriptors] = useState<number[][]>([]);
  const [refBlob, setRefBlob] = useState<Blob | null>(null);
  const [pin, setPin] = useState('');
  const [consentChecked, setConsentChecked] = useState(true);
  const [capturing, setCapturing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void ensureFaceModelsLoaded()
      .then(() => {
        if (active) setModelsReady(true);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load face models.');
      });

    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false })
      .then((stream) => {
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.muted = true;
          videoRef.current.setAttribute('playsinline', 'true');
          void videoRef.current.play().catch(() => {});
        }
      })
      .catch((err) => {
        if (active) setError(`Camera error: ${err instanceof Error ? err.message : 'Permission denied'}`);
      });

    return () => {
      active = false;
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  async function handleCapture() {
    if (!videoRef.current || capturing) return;
    setError(null);
    setCapturing(true);
    try {
      const result = await extractFaceDescriptor(videoRef.current, 320);
      if (!result) {
        setError('No face detected. Ensure good front lighting and keep face centered.');
        return;
      }
      if (result.brightness < 45) {
        setError('Lighting is too dark. Move to a brighter area and retry.');
        return;
      }
      if (descriptors.length === 0) {
        const blob = await compressSelfieToJpeg(videoRef.current, 480, 0.72);
        setRefBlob(blob);
      }
      setDescriptors((prev) => [...prev, result.descriptor]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Capture failed.');
    } finally {
      setCapturing(false);
    }
  }

  async function handleSave() {
    setError(null);
    if (descriptors.length === 0) {
      setError('Capture at least 1 clear face photo (3 recommended).');
      return;
    }
    if (pin && !/^\d{4}$/.test(pin)) {
      setError('Fallback PIN must be exactly 4 digits.');
      return;
    }
    if (!consentChecked) {
      setError('Please confirm employee consent for storing face template & punch selfies.');
      return;
    }
    setSaving(true);
    try {
      let refPath: string | undefined;
      if (refBlob) {
        refPath = await uploadAttendanceSelfie(staff.id, refBlob, 'ref');
      }
      await enrollStaffFaceProfile({
        staffId: staff.id,
        descriptors,
        referencePhotoPath: refPath,
        pin: pin || undefined,
        consentAccepted: consentChecked,
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save face profile.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!window.confirm(`Remove face profile & PIN for ${staff.fullName}?`)) return;
    setSaving(true);
    try {
      await deleteStaffFaceProfile(staff.id);
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete face profile.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <ScanFace className="w-4 h-4 text-indigo-600" />
              Enroll Face — {staff.fullName}
            </h3>
            <p className="text-[11px] text-slate-500 font-mono">{staff.employeeCode} · Topclues WorkTime</p>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          {error && (
            <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <div className="relative rounded-xl overflow-hidden bg-slate-950 aspect-[4/3]">
            <video ref={videoRef} autoPlay muted playsInline className="w-full h-full object-cover -scale-x-100" />
            <div className="absolute bottom-2 left-2 right-2 px-3 py-1.5 rounded-lg bg-slate-900/80 text-white text-[11px] text-center">
              {descriptors.length < 3
                ? `Shot ${descriptors.length + 1} of 3: ${ANGLES[descriptors.length]}`
                : 'All 3 angles captured! Save below.'}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {[0, 1, 2].map((idx) => (
                <span
                  key={idx}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] font-semibold ${
                    descriptors.length > idx
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                      : 'bg-slate-100 text-slate-400 dark:bg-slate-800'
                  }`}
                >
                  {descriptors.length > idx && <CheckCircle2 className="w-3 h-3" />}
                  #{idx + 1}
                </span>
              ))}
            </div>
            <button
              type="button"
              disabled={!modelsReady || capturing || descriptors.length >= 3}
              onClick={() => void handleCapture()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-semibold hover:bg-indigo-700 disabled:opacity-50"
            >
              {capturing || !modelsReady ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
              <span>{!modelsReady ? 'Loading AI...' : 'Capture Angle'}</span>
            </button>
          </div>

          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
              4-Digit Fallback PIN (Optional — used if face fails twice)
            </label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={4}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder="e.g. 4821"
              className="w-36 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono tracking-widest"
            />
          </div>

          <label className="flex items-start gap-2 text-[11px] text-slate-600 dark:text-slate-400 cursor-pointer">
            <input
              type="checkbox"
              checked={consentChecked}
              onChange={(e) => setConsentChecked(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-indigo-600"
            />
            <span>Employee has consented to storing their face embedding &amp; punch selfies for Topclues WorkTime attendance.</span>
          </label>

          <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
            {alreadyEnrolled ? (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleDelete()}
                className="inline-flex items-center gap-1 text-rose-600 hover:underline font-medium"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remove
              </button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 rounded-lg text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving || descriptors.length === 0}
                onClick={() => void handleSave()}
                className="px-4 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save Face Profile'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
