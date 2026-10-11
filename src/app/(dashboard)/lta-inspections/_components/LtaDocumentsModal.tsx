'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { toast } from '@/components/ui/Toast';
import type { LtaInspection } from './types';

interface LtaDocument {
  id: string;
  docType: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
  createdAt?: string;
}

interface LtaDocumentsModalProps {
  inspection: LtaInspection;
  onClose: () => void;
}

const DOC_TYPE_OPTIONS = [
  { value: 'INSPECTION_CERT', label: 'Inspection Certificate' },
  { value: 'ROAD_TAX', label: 'Road Tax' },
  { value: 'TEST_DRIVE', label: 'Test-Drive Sheet' },
  { value: 'OTHER', label: 'Other' },
];

function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function docTypeLabel(value: string): string {
  return DOC_TYPE_OPTIONS.find((o) => o.value === value)?.label ?? value;
}

/** Document manager for a single LTA inspection: list, upload (PDF/image), delete. */
export default function LtaDocumentsModal({ inspection, onClose }: LtaDocumentsModalProps) {
  const [docs, setDocs] = useState<LtaDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [docType, setDocType] = useState('INSPECTION_CERT');
  const fileRef = useRef<HTMLInputElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  useFocusTrap(true, overlayRef, { onEscape: onClose });

  const base = `/api/lta-inspections/${inspection.id}/documents`;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(base);
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error ?? 'Failed to load documents');
      }
      const json = await res.json();
      if (!json.success) throw new Error(json.error ?? 'Failed to load documents');
      setDocs(json.data as LtaDocument[]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load documents');
    } finally {
      setLoading(false);
    }
  }, [base]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- async loader sets state on completion; pre-existing pattern, flagged after react-hooks plugin bump
    void load();
  }, [load]);

  const upload = async (file: File) => {
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('docType', docType);
      const res = await fetch(base, { method: 'POST', body: fd });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error ?? 'Upload failed');
      }
      const json = await res.json();
      if (!json.success) throw new Error(json.error ?? 'Upload failed');
      toast.success('Document uploaded');
      if (fileRef.current) fileRef.current.value = '';
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const remove = async (docId: string) => {
    try {
      const res = await fetch(`${base}/${docId}`, { method: 'DELETE' });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error ?? 'Delete failed');
      }
      const json = await res.json();
      if (!json.success) throw new Error(json.error ?? 'Delete failed');
      setDocs((prev) => prev.filter((d) => d.id !== docId));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  return (
    <div
      ref={overlayRef}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 animate-fade-in backdrop-blur-sm"
      onClick={onClose}
      // react-doctor-disable-next-line react-doctor/prefer-html-dialog -- fires success/error toasts on upload and delete that a top-layer native <dialog> would occlude; matches the suppressed Dialog primitive's top-layer vs z-index layering rationale
      role="dialog"
      aria-modal="true"
      aria-label={`Documents for ${inspection.vehicleNumber}`}
    >
      <div
        className="card w-full max-w-lg p-0 max-h-[85vh] overflow-hidden flex flex-col animate-scale-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b border-neutral-100 px-5 py-4">
          <h2 className="text-base font-semibold text-charcoal">
            LTA documents · <span className="whitespace-nowrap tabular-nums">{inspection.vehicleNumber}</span>
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1.5 text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-charcoal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal"
          >
            <svg className="size-5" aria-hidden fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Upload */}
        <div className="flex flex-col gap-2 border-b border-neutral-100 px-5 py-4 sm:flex-row sm:items-end">
          <label className="flex-1">
            <span className="label-th mb-1 block">Document type</span>
            <select
              value={docType}
              onChange={(e) => setDocType(e.target.value)}
              disabled={uploading}
              className="w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm text-charcoal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal"
            >
              {DOC_TYPE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </label>
          <input
            ref={fileRef}
            type="file"
            aria-label="Upload LTA document"
            accept="application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif"
            disabled={uploading}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void upload(f);
            }}
            className="block w-full text-sm text-neutral-600 file:mr-3 file:rounded-lg file:border-0 file:bg-charcoal file:px-3 file:py-2 file:text-sm file:font-medium file:text-white hover:file:bg-charcoal/90 disabled:opacity-50 sm:w-auto"
          />
        </div>

        {/* List */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {uploading && <p className="mb-2 text-xs text-neutral-500">Uploading…</p>}
          {loading ? (
            <p className="text-sm text-neutral-500">Loading documents…</p>
          ) : docs.length === 0 ? (
            <p className="text-sm text-neutral-400 italic">No documents attached yet.</p>
          ) : (
            <ul className="space-y-2">
              {docs.map((d) => (
                <li
                  key={d.id}
                  className="flex items-center gap-3 rounded-lg border border-neutral-150 bg-white px-3 py-2"
                >
                  <span className={cn(
                    'inline-flex size-9 shrink-0 items-center justify-center rounded-lg',
                    d.mimeType === 'application/pdf' ? 'bg-red-50 text-red-600' : 'bg-blue-50 text-blue-600',
                  )}>
                    <svg className="size-4" aria-hidden fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                    </svg>
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-charcoal" title={d.originalName}>{d.originalName}</p>
                    <p className="text-xs text-neutral-400">{docTypeLabel(d.docType)} · {fmtSize(d.sizeBytes)}</p>
                  </div>
                  <a
                    href={d.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-medium text-charcoal transition-colors hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal"
                  >
                    View
                  </a>
                  <button
                    type="button"
                    onClick={() => remove(d.id)}
                    aria-label={`Delete ${d.originalName}`}
                    className="shrink-0 rounded-lg p-1.5 text-neutral-400 transition-colors hover:bg-red-50 hover:text-red-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal"
                  >
                    <svg className="size-4" aria-hidden fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" />
                    </svg>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
