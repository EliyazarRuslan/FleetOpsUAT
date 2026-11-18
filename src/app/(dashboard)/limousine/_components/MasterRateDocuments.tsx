'use client';

import { useId, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import {
  MASTER_RATE_DOCUMENT_ACCEPT,
  MASTER_RATE_DOCUMENT_MAX_BYTES,
  MASTER_RATE_DOCUMENT_TYPES,
  type AccountMasterRateDocument,
} from '@/lib/limousineAccountRates';

interface DocumentListResponse { success: boolean; data: AccountMasterRateDocument[] }

const documentsUrl = (accountId: string, periodId: string) =>
  `/api/limousine/accounts/${encodeURIComponent(accountId)}/master-rates/${encodeURIComponent(periodId)}/documents`;

export const masterRateDocumentsKey = (accountId: string, periodId: string) =>
  ['limousine-account-master-rate-documents', accountId, periodId] as const;

/** Client-side check mirroring the server's, so a bad pick fails before upload. */
export function masterRateDocumentError(file: File): string | null {
  if (!MASTER_RATE_DOCUMENT_TYPES[file.type]) return `${file.name}: use PDF, image, Word or Excel.`;
  if (file.size === 0) return `${file.name}: file is empty.`;
  if (file.size > MASTER_RATE_DOCUMENT_MAX_BYTES) return `${file.name}: larger than 15MB.`;
  return null;
}

export async function uploadMasterRateDocument(accountId: string, periodId: string, file: File) {
  const body = new FormData();
  body.append('file', file);
  const response = await fetch(documentsUrl(accountId, periodId), { method: 'POST', body });
  const result = await response.json().catch(() => ({})) as { success?: boolean; error?: string };
  if (!response.ok || result.success !== true) throw new Error(result.error ?? `Could not upload ${file.name}`);
}

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(iso: string) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('en-SG', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Singapore' });
}

/** Contract files attached to one master-rate period: list, attach, remove. */
export default function MasterRateDocuments({ accountId, periodId }: { accountId: string; periodId: string }) {
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const headingId = useId();
  const [removing, setRemoving] = useState<AccountMasterRateDocument | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);
  const queryKey = masterRateDocumentsKey(accountId, periodId);

  const documents = useQuery<DocumentListResponse>({
    queryKey,
    queryFn: async () => {
      const response = await fetch(documentsUrl(accountId, periodId));
      const result = await response.json().catch(() => ({})) as DocumentListResponse & { error?: string };
      if (!response.ok || result.success !== true) throw new Error(result.error ?? 'Could not load contract documents');
      return result;
    },
  });

  const upload = useMutation({
    mutationFn: async (files: File[]) => {
      for (const file of files) await uploadMasterRateDocument(accountId, periodId, file);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });

  const remove = useMutation({
    mutationFn: async (document: AccountMasterRateDocument) => {
      const response = await fetch(`${documentsUrl(accountId, periodId)}/${encodeURIComponent(document.id)}`, { method: 'DELETE' });
      const result = await response.json().catch(() => ({})) as { success?: boolean; error?: string };
      if (!response.ok || result.success !== true) throw new Error(result.error ?? 'Could not remove document');
    },
    onSuccess: () => setRemoving(null),
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });

  function onPick(list: FileList | null) {
    const files = Array.from(list ?? []);
    if (inputRef.current) inputRef.current.value = '';
    if (!files.length) return;
    const problems = files.map(masterRateDocumentError).filter(Boolean);
    setPickError(problems.length ? problems.join(' ') : null);
    const valid = files.filter((file) => !masterRateDocumentError(file));
    if (valid.length) upload.mutate(valid);
  }

  const error = pickError ?? upload.error?.message ?? remove.error?.message ?? null;
  const rows = documents.data?.data ?? [];

  return (
    <section aria-labelledby={headingId} className="max-w-xl overflow-hidden rounded-lg border border-dashed border-white/40 bg-[var(--color-charcoal)] text-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-white/25 px-3 py-2">
        <h4 id={headingId} className="text-sm font-semibold text-white">Contract documents</h4>
        <input ref={inputRef} type="file" multiple accept={MASTER_RATE_DOCUMENT_ACCEPT} className="sr-only" tabIndex={-1}
          aria-hidden="true" onChange={(event) => onPick(event.target.files)} />
        <Button type="button" size="sm" variant="outline" disabled={upload.isPending}
          className="border-white/40 bg-[var(--color-charcoal)] text-white hover:bg-white/10 hover:text-white"
          onClick={() => inputRef.current?.click()}>
          {upload.isPending ? 'Uploading...' : 'Attach file'}
        </Button>
      </div>
      {documents.isLoading ? <p className="px-3 py-2 text-sm text-white/70">Loading documents...</p>
        : documents.isError ? <p role="alert" className="px-3 py-2 text-sm text-[var(--color-danger)]">{documents.error.message}</p>
        : rows.length === 0 ? <p className="px-3 py-2 text-sm text-white/70">No files attached to this period. PDF, image, Word or Excel, up to 15MB.</p>
        : (
          <ul className="divide-y divide-white/10">
            {rows.map((document) => (
              <li key={document.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                <a href={document.url} target="_blank" rel="noopener noreferrer"
                  className="min-w-0 truncate font-medium text-[var(--color-primary)] underline-offset-2 hover:underline focus-visible:underline">
                  {document.originalName}
                </a>
                <span className="flex items-center gap-3 text-xs text-white/70">
                  <span className="tabular-nums">{formatSize(document.sizeBytes)}</span>
                  <span>{formatDate(document.createdAt)}</span>
                  <Button type="button" size="sm" variant="ghost" className="text-white hover:bg-white/10 hover:text-white"
                    aria-label={`Remove ${document.originalName}`} onClick={() => setRemoving(document)}>Remove</Button>
                </span>
              </li>
            ))}
          </ul>
        )}
      {error && <p role="alert" className="border-t border-white/10 px-3 py-2 text-sm text-[var(--color-danger)]">{error}</p>}
      <ConfirmDialog open={Boolean(removing)} onClose={() => setRemoving(null)} onConfirm={() => removing && remove.mutate(removing)}
        loading={remove.isPending} variant="danger" title={`Remove ${removing?.originalName ?? 'document'}?`}
        description="The file is detached from this Master contract period." confirmLabel="Remove" />
    </section>
  );
}
