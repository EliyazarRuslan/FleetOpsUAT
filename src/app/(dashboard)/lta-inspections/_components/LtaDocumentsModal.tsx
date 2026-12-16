'use client';

import { DISABLED_CONTROL } from '@/components/ui/controlStates';
import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { cn } from '@/lib/utils';
import Modal from '@/components/ui/modal';
import Select from '@/components/ui/Select';
import QueryState from '@/components/ui/QueryState';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { modalTitle } from '@/components/ui/dialogClose';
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
  { value: 'INSPECTION_CERT', label: 'Inspection certificate' },
  { value: 'ROAD_TAX', label: 'Road tax' },
  { value: 'TEST_DRIVE', label: 'Test-drive sheet' },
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

async function readEnvelope<T>(res: Response, fallback: string): Promise<T> {
  const json = (await res.json().catch(() => null)) as { success?: boolean; data?: T; error?: string } | null;
  if (!res.ok || !json?.success) throw new Error(json?.error ?? fallback);
  return json.data as T;
}

function DocRow({ doc, onDelete, deleting }: { doc: LtaDocument; onDelete: () => void; deleting: boolean }) {
  const isPdf = doc.mimeType === 'application/pdf';
  return (
    <li className="flex items-center gap-3 py-2">
      <span className={cn(
        'inline-flex size-9 shrink-0 items-center justify-center rounded-lg',
        isPdf ? 'bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]' : 'bg-[var(--status-info-bg)] text-[var(--status-info-fg)]',
      )}>
        <svg className="size-4" aria-hidden fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
        </svg>
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-ink" title={doc.originalName}>{doc.originalName}</p>
        <p className="text-xs text-neutral-500">{docTypeLabel(doc.docType)} · {fmtSize(doc.sizeBytes)}</p>
      </div>
      <a
        href={doc.url}
        target="_blank"
        rel="noopener noreferrer"
        className="dashboard-touch touch-link interactive shrink-0 rounded-md px-2.5 py-1.5 text-xs font-medium text-ink hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
      >
        View
      </a>
      <button
        type="button"
        onClick={onDelete}
        disabled={deleting}
        aria-label={`Delete ${doc.originalName}`}
        className={cn('interactive shrink-0 rounded-md p-1.5 text-neutral-500 hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger-fg)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink', DISABLED_CONTROL, 'disabled:bg-transparent disabled:border-transparent')}
      >
        <svg className="size-4" aria-hidden fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" />
        </svg>
      </button>
    </li>
  );
}

/** Document manager for a single LTA inspection: list, upload (PDF/image), delete. */
export default function LtaDocumentsModal({ inspection, onClose }: LtaDocumentsModalProps) {
  const queryClient = useQueryClient();
  const [docType, setDocType] = useState('INSPECTION_CERT');
  const [pendingDelete, setPendingDelete] = useState<LtaDocument | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const base = `/api/lta-inspections/${inspection.id}/documents`;
  const queryKey = ['lta-inspections', inspection.id, 'documents'];

  const docsQuery = useQuery({
    queryKey,
    queryFn: async () => readEnvelope<LtaDocument[]>(await fetch(base), 'Failed to load documents'),
  });

  const upload = useMutation({
    mutationFn: async (file: File) => {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('docType', docType);
      return readEnvelope(await fetch(base, { method: 'POST', body: fd }), 'Upload failed');
    },
    onSuccess: () => {
      toast.success('Document uploaded');
      if (fileRef.current) fileRef.current.value = '';
      void queryClient.invalidateQueries({ queryKey });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const remove = useMutation({
    mutationFn: async (docId: string) => readEnvelope(await fetch(`${base}/${docId}`, { method: 'DELETE' }), 'Delete failed'),
    onSuccess: () => {
      setPendingDelete(null);
      void queryClient.invalidateQueries({ queryKey });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const docs = docsQuery.data ?? [];

  return (
    <Modal open onClose={onClose} title={modalTitle('LTA documents', inspection.vehicleNumber)} size="md">
      <div className="space-y-4">
        <div className="flex flex-col gap-2 border-b border-neutral-100 pb-4 sm:flex-row sm:items-end">
          <Select
            label="Document type"
            className="flex-1"
            value={docType}
            onChange={(e) => setDocType(e.target.value)}
            disabled={upload.isPending}
            options={DOC_TYPE_OPTIONS}
          />
          <input
            ref={fileRef}
            type="file"
            aria-label="Upload LTA document"
            accept="application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif"
            disabled={upload.isPending}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) upload.mutate(f);
            }}
            className="block w-full text-sm text-neutral-600 file:mr-3 file:rounded-md file:border-0 file:bg-inverse file:px-3 file:py-2 file:text-sm file:font-medium file:text-on-inverse enabled:hover:file:bg-inverse/90 disabled:file:bg-disabled-bg disabled:file:text-disabled-fg disabled:cursor-default disabled:bg-muted-bg disabled:text-ink sm:w-auto"
          />
        </div>

        {upload.isPending && <p className="text-xs text-neutral-500" aria-live="polite">Uploading…</p>}
        <QueryState
          query={docsQuery}
          what="documents"
          bare
          isEmpty={docs.length === 0}
          empty={{ title: 'No documents attached yet', description: 'Pick a type and choose a file to upload.' }}
        >
          <ul className="divide-y divide-[var(--color-warm-border)]">
            {docs.map((d) => (
              <DocRow key={d.id} doc={d} deleting={remove.isPending} onDelete={() => setPendingDelete(d)} />
            ))}
          </ul>
        </QueryState>
      </div>
      <ConfirmDialog
        open={pendingDelete !== null}
        onClose={() => setPendingDelete(null)}
        onConfirm={() => { if (pendingDelete) remove.mutate(pendingDelete.id); }}
        title="Delete document?"
        description={pendingDelete
          ? `${pendingDelete.originalName} (${docTypeLabel(pendingDelete.docType)}) will be removed from ${inspection.vehicleNumber}. This can't be undone.`
          : undefined}
        confirmLabel="Delete document"
        variant="danger"
        loading={remove.isPending}
      />
    </Modal>
  );
}
