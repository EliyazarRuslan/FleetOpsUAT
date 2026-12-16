'use client';

import { useId, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { formatJobDateOfInstant } from '@/lib/limousineTrip';
import { MASTER_RATE_DOCUMENT_ACCEPT, type AccountMasterRateDocument } from '@/lib/limousineAccountRates';
import {
  documentRequest, inSequence, masterRateDocumentError, masterRateDocumentsUrl as documentsUrl, uploadMasterRateDocument,
} from '../_lib/documents';

interface DocumentListResponse { success: boolean; data: AccountMasterRateDocument[] }

const masterRateDocumentsKey = (accountId: string, periodId: string) =>
  ['limousine-account-master-rate-documents', accountId, periodId] as const;

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const formatDate = formatJobDateOfInstant;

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
    queryFn: () => documentRequest<DocumentListResponse & { error?: string }>(documentsUrl(accountId, periodId), 'Could not load contract documents'),
  });

  const upload = useMutation({
    mutationFn: (files: File[]) => inSequence(files, (file) => uploadMasterRateDocument(accountId, periodId, file)),
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });

  const remove = useMutation({
    mutationFn: async (document: AccountMasterRateDocument) => {
      await documentRequest(`${documentsUrl(accountId, periodId)}/${encodeURIComponent(document.id)}`, 'Could not remove document', { method: 'DELETE' });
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
    <section aria-labelledby={headingId} className="max-w-xl overflow-hidden rounded-lg border border-dashed border-[var(--color-control-border)] bg-surface-raised text-ink">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-[var(--color-warm-border)] px-3 py-2">
        <h4 id={headingId} className="text-sm font-semibold text-ink">Contract documents</h4>
        <input ref={inputRef} type="file" multiple accept={MASTER_RATE_DOCUMENT_ACCEPT} className="sr-only" tabIndex={-1}
          aria-hidden="true" onChange={(event) => onPick(event.target.files)} />
        <Button type="button" size="sm" variant="outline" disabled={upload.isPending}
          onClick={() => inputRef.current?.click()}>
          {upload.isPending ? 'Uploading...' : 'Attach file'}
        </Button>
      </div>
      {documents.isLoading ? <p className="px-3 py-2 text-sm text-neutral-500">Loading documents...</p>
        : documents.isError ? <p role="alert" className="px-3 py-2 text-sm text-[var(--status-danger-fg)]">{documents.error.message}</p>
        : rows.length === 0 ? <p className="px-3 py-2 text-sm text-neutral-500">No files attached to this period. PDF, image, Word or Excel, up to 15MB.</p>
        : (
          <ul className="divide-y divide-[var(--color-warm-border)]">
            {rows.map((document) => (
              <li key={document.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                <a href={document.url} target="_blank" rel="noopener noreferrer"
                  className="touch-hit min-w-0 font-medium text-[var(--color-primary-accessible)] underline-offset-2 hover:underline focus-visible:underline">
                  <span className="block truncate">{document.originalName}</span>
                </a>
                <span className="flex items-center gap-3 text-xs text-neutral-500">
                  <span className="tabular-nums">{formatSize(document.sizeBytes)}</span>
                  <span>{formatDate(document.createdAt)}</span>
                  <Button type="button" size="sm" variant="ghost"
                    aria-label={`Remove ${document.originalName}`} onClick={() => setRemoving(document)}>Remove</Button>
                </span>
              </li>
            ))}
          </ul>
        )}
      {error && <p role="alert" className="border-t border-[var(--color-warm-border)] px-3 py-2 text-sm text-[var(--status-danger-fg)]">{error}</p>}
      <ConfirmDialog open={Boolean(removing)} onClose={() => setRemoving(null)} onConfirm={() => removing && remove.mutate(removing)}
        loading={remove.isPending} variant="danger" title={`Remove ${removing?.originalName ?? 'document'}?`}
        description="The file is detached from this Master contract period." confirmLabel="Remove" />
    </section>
  );
}
