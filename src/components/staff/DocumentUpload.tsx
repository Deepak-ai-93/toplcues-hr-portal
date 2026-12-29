/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { FileUp, Loader2 } from 'lucide-react';
import React, { useRef, useState } from 'react';
import { uploadStaffDocument } from '../../lib/api';
import type { DocumentType, StaffDocument } from '../../types';

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'image/png',
  'image/jpeg',
]);

interface DocumentUploadProps {
  staffId: string;
  documentType: DocumentType;
  uploadedBy: string;
  label?: string;
  description?: string;
  visibleFrom?: string;
  expiresAt?: string;
  onUploaded: (doc: StaffDocument) => void;
}

export const DocumentUpload: React.FC<DocumentUploadProps> = ({
  staffId,
  documentType,
  uploadedBy,
  label = 'Upload Document (PDF, DOC, XLS, PNG/JPG, max 5MB)',
  description,
  visibleFrom,
  expiresAt,
  onUploaded,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function processFile(file: File) {
    setError(null);
    if (file.size > MAX_FILE_BYTES) {
      setError('File size exceeds the 5MB limit.');
      return;
    }
    if (file.type && !ALLOWED_MIME_TYPES.has(file.type)) {
      setError('Unsupported file format. Allowed: PDF, DOC, DOCX, XLS, XLSX, PNG, JPG.');
      return;
    }

    setIsUploading(true);
    try {
      const doc = await uploadStaffDocument({
        staffId,
        file,
        documentType,
        uploadedBy,
        description,
        visibleFrom,
        expiresAt,
      });
      onUploaded(doc);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setIsUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  return (
    <div className="space-y-1.5">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          const file = e.dataTransfer.files?.[0];
          if (file) void processFile(file);
        }}
        onClick={() => inputRef.current?.click()}
        className={`border-2 border-dashed rounded-xl p-4 text-center cursor-pointer transition-colors ${
          isDragging
            ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/30'
            : 'border-slate-300 dark:border-slate-700 hover:border-indigo-400 bg-slate-50/60 dark:bg-slate-800/40'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void processFile(file);
          }}
        />
        <div className="flex flex-col items-center gap-1.5">
          {isUploading ? (
            <Loader2 className="w-5 h-5 text-indigo-600 animate-spin" />
          ) : (
            <FileUp className="w-5 h-5 text-slate-400" />
          )}
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
            {isUploading ? 'Uploading...' : label}
          </span>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Drag & drop or click to browse
          </span>
        </div>
      </div>
      {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}
    </div>
  );
};
