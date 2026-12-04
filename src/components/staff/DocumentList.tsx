/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Download, FileText, Trash2 } from 'lucide-react';
import React, { useState } from 'react';
import { deleteStaffDocument, getDocumentSignedUrl } from '../../lib/api';
import type { StaffDocument } from '../../types';

interface DocumentListProps {
  documents: StaffDocument[];
  canDelete?: boolean;
  onDeleted?: (id: string) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const DocumentList: React.FC<DocumentListProps> = ({
  documents,
  canDelete = false,
  onDeleted,
}) => {
  const [busyId, setBusyId] = useState<string | null>(null);

  async function handleDownload(doc: StaffDocument) {
    setBusyId(doc.id);
    try {
      const url = await getDocumentSignedUrl(doc.filePath);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Unable to download document.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(doc: StaffDocument) {
    if (!window.confirm(`Delete "${doc.fileName}"?`)) return;
    setBusyId(doc.id);
    try {
      await deleteStaffDocument(doc);
      onDeleted?.(doc.id);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Unable to delete document.');
    } finally {
      setBusyId(null);
    }
  }

  if (documents.length === 0) {
    return (
      <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
        No documents uploaded yet.
      </p>
    );
  }

  return (
    <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
      {documents.map((doc) => (
        <div
          key={doc.id}
          className="px-3 py-2.5 flex items-center justify-between gap-3 bg-white dark:bg-slate-900"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                {doc.fileName}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {doc.documentType.replace(/_/g, ' ')} • {formatBytes(doc.fileSize)} •{' '}
                {new Date(doc.uploadedAt).toLocaleDateString('en-IN')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={busyId === doc.id}
              onClick={() => void handleDownload(doc)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200"
            >
              <Download className="w-3.5 h-3.5" />
              View
            </button>
            {canDelete && (
              <button
                type="button"
                disabled={busyId === doc.id}
                onClick={() => void handleDelete(doc)}
                aria-label="Delete document"
                className="p-1.5 rounded text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
};
