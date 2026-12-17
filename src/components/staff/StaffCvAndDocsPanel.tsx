/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  PenTool,
  Plus,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import {
  deleteStaffDocument,
  downloadStaffDocumentBytes,
  getDocumentSignedUrl,
  listStaffDocuments,
  saveStaffCv,
  uploadStaffDocument,
} from '../../lib/api';
import {
  buildDefaultCvData,
  generateMergedCvAndDocumentsPdf,
  getMergedCvFileName,
} from '../../lib/cvPdfGenerator';
import type { StaffCvData, StaffDocument, StaffProfile } from '../../types';

interface StaffCvAndDocsPanelProps {
  staff: StaffProfile;
  uploaderEmail: string;
  canDownloadMergedPdf?: boolean;
  onCvSaved?: (cv: StaffCvData) => void;
}

const MAX_CV_DOCS = 4;
const MAX_DOC_SIZE_KB = 1024; // 1 MB small-size limit for supporting documents
const MAX_DOC_SIZE_BYTES = MAX_DOC_SIZE_KB * 1024;
const MAX_SIGNATURE_SIZE_KB = 200; // 200 KB small-size limit for PNG signature
const MAX_SIGNATURE_SIZE_BYTES = MAX_SIGNATURE_SIZE_KB * 1024;

export const StaffCvAndDocsPanel: React.FC<StaffCvAndDocsPanelProps> = ({
  staff,
  uploaderEmail,
  canDownloadMergedPdf = true,
  onCvSaved,
}) => {
  const [cv, setCv] = useState<StaffCvData>(() => buildDefaultCvData(staff));
  const [docs, setDocs] = useState<StaffDocument[]>([]);
  const [signatureDoc, setSignatureDoc] = useState<StaffDocument | null>(null);
  const [signaturePreviewUrl, setSignaturePreviewUrl] = useState<string | null>(null);
  const [loadingDocs, setLoadingDocs] = useState<boolean>(true);
  const [savingCv, setSavingCv] = useState<boolean>(false);
  const [uploadingDoc, setUploadingDoc] = useState<boolean>(false);
  const [uploadingSignature, setUploadingSignature] = useState<boolean>(false);
  const [downloadingPdf, setDownloadingPdf] = useState<boolean>(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    setCv(buildDefaultCvData(staff));
  }, [staff.id, staff.cvData]);

  useEffect(() => {
    let active = true;
    setLoadingDocs(true);
    setSignaturePreviewUrl(null);
    Promise.all([
      listStaffDocuments(staff.id, 'CV_ATTACHMENT'),
      listStaffDocuments(staff.id, 'CV_SIGNATURE'),
    ])
      .then(async ([attachmentRows, sigRows]) => {
        if (!active) return;
        setDocs(attachmentRows);
        const latestSig = sigRows[0] ?? null;
        setSignatureDoc(latestSig);
        if (latestSig) {
          const url = await getDocumentSignedUrl(latestSig.filePath).catch(() => null);
          if (active) setSignaturePreviewUrl(url);
        }
      })
      .catch(() => {
        if (active) {
          setDocs([]);
          setSignatureDoc(null);
        }
      })
      .finally(() => {
        if (active) setLoadingDocs(false);
      });
    return () => {
      active = false;
    };
  }, [staff.id]);

  async function handleSaveCv(e: React.FormEvent) {
    e.preventDefault();
    setSavingCv(true);
    setStatusMsg(null);
    try {
      const saved = await saveStaffCv(staff.id, cv);
      onCvSaved?.(saved);
      setStatusMsg({ type: 'success', text: 'CV details saved successfully.' });
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save CV details.',
      });
    } finally {
      setSavingCv(false);
    }
  }

  async function handleUploadDoc(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (docs.length >= MAX_CV_DOCS) {
      setStatusMsg({
        type: 'error',
        text: `Maximum of ${MAX_CV_DOCS} supporting documents allowed.`,
      });
      return;
    }

    const allowedTypes = ['application/pdf', 'image/png', 'image/jpeg', 'image/jpg'];
    const lowerName = file.name.toLowerCase();
    const validExt =
      lowerName.endsWith('.pdf') ||
      lowerName.endsWith('.png') ||
      lowerName.endsWith('.jpg') ||
      lowerName.endsWith('.jpeg');
    if (!allowedTypes.includes(file.type) && !validExt) {
      setStatusMsg({
        type: 'error',
        text: 'Please upload a PDF, PNG, or JPG file.',
      });
      return;
    }

    if (file.size > MAX_DOC_SIZE_BYTES) {
      const sizeKb = Math.round(file.size / 1024);
      setStatusMsg({
        type: 'error',
        text: `Document size (${sizeKb} KB) exceeds the ${MAX_DOC_SIZE_KB} KB (1 MB) limit. Please upload a smaller file.`,
      });
      return;
    }

    setUploadingDoc(true);
    setStatusMsg(null);
    try {
      const created = await uploadStaffDocument({
        staffId: staff.id,
        file,
        documentType: 'CV_ATTACHMENT',
        uploadedBy: uploaderEmail,
      });
      setDocs((prev) => [created, ...prev]);
      setStatusMsg({ type: 'success', text: `Uploaded "${file.name}".` });
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to upload document.',
      });
    } finally {
      setUploadingDoc(false);
    }
  }

  async function handleDeleteDoc(doc: StaffDocument) {
    setStatusMsg(null);
    try {
      await deleteStaffDocument(doc);
      setDocs((prev) => prev.filter((d) => d.id !== doc.id));
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to remove document.',
      });
    }
  }

  async function handleOpenDoc(doc: StaffDocument) {
    try {
      const url = await getDocumentSignedUrl(doc.filePath);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to open document.',
      });
    }
  }

  async function handleUploadSignature(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const lowerName = file.name.toLowerCase();
    if (file.type !== 'image/png' || !lowerName.endsWith('.png')) {
      setStatusMsg({
        type: 'error',
        text: 'Signature must be a PNG file (.png only).',
      });
      return;
    }

    if (file.size > MAX_SIGNATURE_SIZE_BYTES) {
      const sizeKb = Math.round(file.size / 1024);
      setStatusMsg({
        type: 'error',
        text: `Signature PNG size (${sizeKb} KB) exceeds ${MAX_SIGNATURE_SIZE_KB} KB. Please upload a smaller PNG.`,
      });
      return;
    }

    setUploadingSignature(true);
    setStatusMsg(null);
    try {
      if (signatureDoc) {
        await deleteStaffDocument(signatureDoc).catch(() => {});
      }
      const created = await uploadStaffDocument({
        staffId: staff.id,
        file,
        documentType: 'CV_SIGNATURE',
        uploadedBy: uploaderEmail,
        description: 'CV Signature PNG',
      });
      setSignatureDoc(created);
      const url = await getDocumentSignedUrl(created.filePath).catch(() => null);
      setSignaturePreviewUrl(url);
      setStatusMsg({ type: 'success', text: 'CV signature PNG uploaded successfully.' });
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to upload signature PNG.',
      });
    } finally {
      setUploadingSignature(false);
    }
  }

  async function handleDeleteSignature() {
    if (!signatureDoc) return;
    setStatusMsg(null);
    try {
      await deleteStaffDocument(signatureDoc);
      setSignatureDoc(null);
      setSignaturePreviewUrl(null);
      setStatusMsg({ type: 'success', text: 'Signature removed.' });
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to remove signature.',
      });
    }
  }

  async function handleDownloadMergedPdf() {
    setDownloadingPdf(true);
    setStatusMsg(null);
    try {
      const blob = await generateMergedCvAndDocumentsPdf(
        cv,
        docs,
        downloadStaffDocumentBytes,
        signatureDoc
      );
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = getMergedCvFileName(cv.name || staff.fullName);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to generate combined CV PDF.',
      });
    } finally {
      setDownloadingPdf(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
            <FileText className="w-4 h-4 text-indigo-600" />
            <span>Resume / CV &amp; Supporting Documents (Max {MAX_CV_DOCS})</span>
          </h4>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Fill CV fields in reference format and attach up to {MAX_CV_DOCS} PDF/image documents.
          </p>
        </div>

        {canDownloadMergedPdf && (
          <button
            type="button"
            onClick={handleDownloadMergedPdf}
            disabled={downloadingPdf}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>
              {downloadingPdf
                ? 'Building Single PDF...'
                : `Download CV + Docs (${docs.length}) PDF`}
            </span>
          </button>
        )}
      </div>

      {statusMsg && (
        <div
          className={`p-2.5 rounded-lg border text-xs flex items-center gap-2 ${
            statusMsg.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300'
          }`}
        >
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{statusMsg.text}</span>
        </div>
      )}

      {/* CV Signature (PNG only, small KB) */}
      <div className="p-3.5 rounded-xl border border-indigo-200/80 dark:border-indigo-900/60 bg-indigo-50/40 dark:bg-indigo-950/20 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
              <PenTool className="w-3.5 h-3.5 text-indigo-600" />
              <span>CV Signature (.png only, max {MAX_SIGNATURE_SIZE_KB} KB)</span>
            </div>
            <p className="text-[11px] text-indigo-700 dark:text-indigo-300 mt-0.5">
              Signature will only be used for generating CV with signature.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-lg border transition-colors ${
                uploadingSignature
                  ? 'opacity-50 cursor-not-allowed bg-slate-100 text-slate-400 border-slate-200'
                  : 'cursor-pointer bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-50'
              }`}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>
                {uploadingSignature
                  ? 'Uploading...'
                  : signatureDoc
                  ? 'Replace PNG'
                  : 'Upload Signature (.png)'}
              </span>
              <input
                type="file"
                accept=".png,image/png"
                disabled={uploadingSignature}
                onChange={handleUploadSignature}
                className="hidden"
              />
            </label>
            {signatureDoc && (
              <button
                type="button"
                onClick={handleDeleteSignature}
                className="p-1 text-slate-500 hover:text-rose-600"
                title="Remove signature"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {signatureDoc && (
          <div className="flex items-center gap-3 p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            {signaturePreviewUrl ? (
              <img
                src={signaturePreviewUrl}
                alt="CV Signature"
                className="h-10 max-w-[160px] object-contain bg-white rounded px-1"
              />
            ) : (
              <span className="text-[11px] text-slate-400">Preview unavailable</span>
            )}
            <div className="text-[11px] text-slate-500 font-mono truncate">
              {signatureDoc.fileName} ({Math.max(1, Math.round(signatureDoc.fileSize / 1024))} KB)
            </div>
          </div>
        )}
      </div>

      {/* Supporting Documents (Up to 4) */}
      <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              Attached Documents ({docs.length} / {MAX_CV_DOCS})
            </div>
            <div className="text-[10px] text-slate-400">
              PDF, PNG, or JPG only · Max {MAX_DOC_SIZE_KB} KB (1 MB) per file
            </div>
          </div>
          <label
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-lg border transition-colors ${
              docs.length >= MAX_CV_DOCS || uploadingDoc
                ? 'opacity-50 cursor-not-allowed bg-slate-100 text-slate-400 border-slate-200'
                : 'cursor-pointer bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-50'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{uploadingDoc ? 'Uploading...' : 'Upload Document (PDF/Image)'}</span>
            <input
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
              disabled={docs.length >= MAX_CV_DOCS || uploadingDoc}
              onChange={handleUploadDoc}
              className="hidden"
            />
          </label>
        </div>

        {loadingDocs ? (
          <div className="text-xs text-slate-400">Loading documents...</div>
        ) : docs.length === 0 ? (
          <div className="text-xs text-slate-400">
            No supporting documents uploaded yet (up to {MAX_CV_DOCS} PDF or JPG/PNG files).
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-700/60 bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800">
            {docs.map((d, idx) => (
              <div
                key={d.id}
                className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0 flex items-center gap-2">
                  <span className="font-mono text-[10px] text-slate-400">{idx + 1}.</span>
                  <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                    {d.fileName}
                  </span>
                  <span className="text-[10px] text-slate-400 shrink-0">
                    ({Math.max(1, Math.round(d.fileSize / 1024))} KB)
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleOpenDoc(d)}
                    className="p-1 text-slate-500 hover:text-indigo-600"
                    title="Preview document"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteDoc(d)}
                    className="p-1 text-slate-500 hover:text-rose-600"
                    title="Delete document"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* CV Fields Form */}
      <form onSubmit={handleSaveCv} className="space-y-4 text-xs">
        {/* Personal Information */}
        <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2.5">
          <div className="font-bold text-slate-800 dark:text-slate-200">Personal Information</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="space-y-1">
              <span className="text-[11px] text-slate-500">Name</span>
              <input
                type="text"
                value={cv.name}
                onChange={(e) => setCv((p) => ({ ...p, name: e.target.value }))}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-500">Phone</span>
              <input
                type="text"
                value={cv.phone}
                onChange={(e) => setCv((p) => ({ ...p, phone: e.target.value }))}
                placeholder="+91 ..."
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-500">Address</span>
              <input
                type="text"
                value={cv.address}
                onChange={(e) => setCv((p) => ({ ...p, address: e.target.value }))}
                placeholder="Junagadh, Gujarat, India"
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-500">City, State, Zip</span>
              <input
                type="text"
                value={cv.cityStateZip}
                onChange={(e) => setCv((p) => ({ ...p, cityStateZip: e.target.value }))}
                placeholder="Junagadh, Gujarat, India"
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-500">Email</span>
              <input
                type="email"
                value={cv.email}
                onChange={(e) => setCv((p) => ({ ...p, email: e.target.value }))}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-slate-500">LinkedIn</span>
              <input
                type="text"
                value={cv.linkedIn}
                onChange={(e) => setCv((p) => ({ ...p, linkedIn: e.target.value }))}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </label>
          </div>
        </div>

        {/* Objective */}
        <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1.5">
          <div className="font-bold text-slate-800 dark:text-slate-200">Objective</div>
          <textarea
            rows={2}
            value={cv.objective}
            onChange={(e) => setCv((p) => ({ ...p, objective: e.target.value }))}
            placeholder="Motivated and skilled..."
            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
          />
        </div>

        {/* Education */}
        <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="font-bold text-slate-800 dark:text-slate-200">Education</span>
            <button
              type="button"
              onClick={() =>
                setCv((p) => ({
                  ...p,
                  education: [
                    ...p.education,
                    { degreeTitle: '', institutionName: '', datesAttended: '', relevantCoursework: '', thesisProjectTitle: '' },
                  ],
                }))
              }
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:underline"
            >
              <Plus className="w-3 h-3" /> Add Education
            </button>
          </div>
          {cv.education.map((edu, idx) => (
            <div key={idx} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  placeholder="Degree Title (e.g. BCA, MSc)"
                  value={edu.degreeTitle}
                  onChange={(e) =>
                    setCv((p) => ({
                      ...p,
                      education: p.education.map((x, i) => (i === idx ? { ...x, degreeTitle: e.target.value } : x)),
                    }))
                  }
                  className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
                <input
                  type="text"
                  placeholder="University / Institution Name"
                  value={edu.institutionName}
                  onChange={(e) =>
                    setCv((p) => ({
                      ...p,
                      education: p.education.map((x, i) => (i === idx ? { ...x, institutionName: e.target.value } : x)),
                    }))
                  }
                  className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
                <div className="flex items-center gap-1">
                  <input
                    type="text"
                    placeholder="Dates (e.g. 2018 - 2023)"
                    value={edu.datesAttended}
                    onChange={(e) =>
                      setCv((p) => ({
                        ...p,
                        education: p.education.map((x, i) => (i === idx ? { ...x, datesAttended: e.target.value } : x)),
                      }))
                    }
                    className="flex-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                  {cv.education.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setCv((p) => ({ ...p, education: p.education.filter((_, i) => i !== idx) }))
                      }
                      className="p-1 text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="Relevant Coursework / Honors (optional)"
                  value={edu.relevantCoursework || ''}
                  onChange={(e) =>
                    setCv((p) => ({
                      ...p,
                      education: p.education.map((x, i) => (i === idx ? { ...x, relevantCoursework: e.target.value } : x)),
                    }))
                  }
                  className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
                <input
                  type="text"
                  placeholder="Thesis / Project Title (optional)"
                  value={edu.thesisProjectTitle || ''}
                  onChange={(e) =>
                    setCv((p) => ({
                      ...p,
                      education: p.education.map((x, i) => (i === idx ? { ...x, thesisProjectTitle: e.target.value } : x)),
                    }))
                  }
                  className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
            </div>
          ))}
        </div>

        {/* Professional Experience */}
        <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="font-bold text-slate-800 dark:text-slate-200">Professional Experience</span>
            <button
              type="button"
              onClick={() =>
                setCv((p) => ({
                  ...p,
                  experience: [
                    ...p.experience,
                    { jobTitle: '', companyName: '', cityState: '', datesOfEmployment: '', responsibilities: ['', '', ''] },
                  ],
                }))
              }
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:underline"
            >
              <Plus className="w-3 h-3" /> Add Experience
            </button>
          </div>
          {cv.experience.map((exp, idx) => (
            <div key={idx} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <input
                  type="text"
                  placeholder="Job Title"
                  value={exp.jobTitle}
                  onChange={(e) =>
                    setCv((p) => ({
                      ...p,
                      experience: p.experience.map((x, i) => (i === idx ? { ...x, jobTitle: e.target.value } : x)),
                    }))
                  }
                  className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
                <input
                  type="text"
                  placeholder="Company Name"
                  value={exp.companyName}
                  onChange={(e) =>
                    setCv((p) => ({
                      ...p,
                      experience: p.experience.map((x, i) => (i === idx ? { ...x, companyName: e.target.value } : x)),
                    }))
                  }
                  className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
                <input
                  type="text"
                  placeholder="City, State"
                  value={exp.cityState}
                  onChange={(e) =>
                    setCv((p) => ({
                      ...p,
                      experience: p.experience.map((x, i) => (i === idx ? { ...x, cityState: e.target.value } : x)),
                    }))
                  }
                  className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
                <div className="flex items-center gap-1">
                  <input
                    type="text"
                    placeholder="Dates (2023 to present)"
                    value={exp.datesOfEmployment}
                    onChange={(e) =>
                      setCv((p) => ({
                        ...p,
                        experience: p.experience.map((x, i) => (i === idx ? { ...x, datesOfEmployment: e.target.value } : x)),
                      }))
                    }
                    className="flex-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                  {cv.experience.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setCv((p) => ({ ...p, experience: p.experience.filter((_, i) => i !== idx) }))
                      }
                      className="p-1 text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {[0, 1, 2].map((rIdx) => (
                  <input
                    key={rIdx}
                    type="text"
                    placeholder={`Responsibility / Achievement ${rIdx + 1}`}
                    value={exp.responsibilities?.[rIdx] || ''}
                    onChange={(e) =>
                      setCv((p) => ({
                        ...p,
                        experience: p.experience.map((x, i) => {
                          if (i !== idx) return x;
                          const next = [...(x.responsibilities || ['', '', ''])];
                          next[rIdx] = e.target.value;
                          return { ...x, responsibilities: next };
                        }),
                      }))
                    }
                    className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* Skills */}
        <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1.5">
          <div className="font-bold text-slate-800 dark:text-slate-200">Skills</div>
          <textarea
            rows={2}
            value={cv.skills}
            onChange={(e) => setCv((p) => ({ ...p, skills: e.target.value }))}
            placeholder="Skilled in web development (HTML, CSS, PHP), WordPress, SEO..."
            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
          />
        </div>

        {/* Certifications */}
        <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-bold text-slate-800 dark:text-slate-200">Certifications</span>
            <button
              type="button"
              onClick={() =>
                setCv((p) => ({
                  ...p,
                  certifications: [...p.certifications, { certificationName: '', issuingOrganization: '', date: '' }],
                }))
              }
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:underline"
            >
              <Plus className="w-3 h-3" /> Add Certification
            </button>
          </div>
          {cv.certifications.map((cert, idx) => (
            <div key={idx} className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-center">
              <input
                type="text"
                placeholder="Certification Name"
                value={cert.certificationName}
                onChange={(e) =>
                  setCv((p) => ({
                    ...p,
                    certifications: p.certifications.map((x, i) => (i === idx ? { ...x, certificationName: e.target.value } : x)),
                  }))
                }
                className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
              <input
                type="text"
                placeholder="Issuing Organization"
                value={cert.issuingOrganization}
                onChange={(e) =>
                  setCv((p) => ({
                    ...p,
                    certifications: p.certifications.map((x, i) => (i === idx ? { ...x, issuingOrganization: e.target.value } : x)),
                  }))
                }
                className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
              <div className="flex items-center gap-1">
                <input
                  type="text"
                  placeholder="Date (e.g. 2023)"
                  value={cert.date}
                  onChange={(e) =>
                    setCv((p) => ({
                      ...p,
                      certifications: p.certifications.map((x, i) => (i === idx ? { ...x, date: e.target.value } : x)),
                    }))
                  }
                  className="flex-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
                {cv.certifications.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setCv((p) => ({ ...p, certifications: p.certifications.filter((_, i) => i !== idx) }))
                    }
                    className="p-1 text-slate-400 hover:text-rose-600"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Projects */}
        <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-bold text-slate-800 dark:text-slate-200">Projects</span>
            <button
              type="button"
              onClick={() =>
                setCv((p) => ({
                  ...p,
                  projects: [...p.projects, { projectTitle: '', description: '' }],
                }))
              }
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:underline"
            >
              <Plus className="w-3 h-3" /> Add Project
            </button>
          </div>
          {cv.projects.map((proj, idx) => (
            <div key={idx} className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-start">
              <input
                type="text"
                placeholder="Project Title"
                value={proj.projectTitle}
                onChange={(e) =>
                  setCv((p) => ({
                    ...p,
                    projects: p.projects.map((x, i) => (i === idx ? { ...x, projectTitle: e.target.value } : x)),
                  }))
                }
                className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
              <div className="sm:col-span-2 flex items-start gap-1">
                <input
                  type="text"
                  placeholder="Description"
                  value={proj.description}
                  onChange={(e) =>
                    setCv((p) => ({
                      ...p,
                      projects: p.projects.map((x, i) => (i === idx ? { ...x, description: e.target.value } : x)),
                    }))
                  }
                  className="flex-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
                {cv.projects.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setCv((p) => ({ ...p, projects: p.projects.filter((_, i) => i !== idx) }))
                    }
                    className="p-1 text-slate-400 hover:text-rose-600"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* References */}
        <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1.5">
          <div className="font-bold text-slate-800 dark:text-slate-200">References</div>
          <input
            type="text"
            value={cv.referencesText}
            onChange={(e) => setCv((p) => ({ ...p, referencesText: e.target.value }))}
            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
          />
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingCv}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg font-semibold bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{savingCv ? 'Saving CV...' : 'Save CV Details'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
