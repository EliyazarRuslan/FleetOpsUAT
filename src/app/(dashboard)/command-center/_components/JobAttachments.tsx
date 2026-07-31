'use client';

import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import AttachmentGrid from '@/components/command-center/AttachmentGrid';
import { toast } from '@/components/ui/Toast';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import {
  ATTACHMENT_ACCEPT,
  MAX_ATTACHMENTS_PER_REQUEST,
  photoIdFromUploadUrl,
} from '@/lib/detailingAttachments';
import {
  photoCaptionMap,
  type PhotoCaption,
  type WorkshopScopePair,
} from '../_lib/workshopScopes';

interface JobAttachmentsProps {
  jobId: string;
  urls: string[];
  /** Raw pairs (array from the API or the JSON string the optimistic cache
   *  holds) — the source of the per-visit captions for mobile photos. */
  workshopScopes: WorkshopScopePair[] | string | null | undefined;
}

interface WebAttachment {
  url: string;
  mimeType: string | null;
  uploadedBy: string | null;
  uploadedAt: string | null;
}

/**
 * The expanded job card's ATTACHMENT section: every file on the job, captioned
 * by visit (mobile captures) or by uploader (web uploads), plus the add tile
 * for users allowed to contribute from the web.
 */
export default function JobAttachments({ jobId, urls, workshopScopes }: JobAttachmentsProps) {
  const [uploading, setUploading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();
  const { canDo } = useModulePermissions('detailing');

  // Uploader/time for web-uploaded files only — mobile's static /uploads/
  // paths carry their metadata in workshop_scopes, so skip the fetch when the
  // job has no Photo-row attachments.
  const hasWebUploads = urls.some((u) => photoIdFromUploadUrl(u) !== null);
  const { data: webAttachments } = useQuery<WebAttachment[]>({
    queryKey: ['detailing-attachments', jobId],
    queryFn: async () => {
      const res = await fetch(`/api/detailing/${encodeURIComponent(jobId)}/attachments`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error ?? 'Failed to load attachments');
      }
      const json = await res.json();
      if (!json.success) throw new Error(json.error ?? 'Failed to load attachments');
      return json.data as WebAttachment[];
    },
    enabled: hasWebUploads,
    staleTime: 60_000,
  });

  const captions: Record<string, PhotoCaption> = { ...photoCaptionMap(workshopScopes) };
  for (const a of webAttachments ?? []) {
    captions[a.url] = { scope: null, at: a.uploadedAt, by: a.uploadedBy, mimeType: a.mimeType };
  }

  async function handleFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (inputRef.current) inputRef.current.value = '';
    if (files.length === 0) return;
    if (files.length > MAX_ATTACHMENTS_PER_REQUEST) {
      toast.error(`Too many files — upload up to ${MAX_ATTACHMENTS_PER_REQUEST} at a time.`);
      return;
    }

    setUploading(true);
    try {
      const form = new FormData();
      for (const file of files) form.append('files', file);
      const res = await fetch(`/api/detailing/${encodeURIComponent(jobId)}/attachments`, {
        method: 'POST',
        body: form,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error ?? 'Upload failed');
      }
      const json = await res.json();
      if (!json.success) throw new Error(json.error ?? 'Upload failed');

      const added = (json.data?.added as number | undefined) ?? files.length;
      toast.success(`Uploaded ${added} attachment${added === 1 ? '' : 's'}`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['detailing'] }),
        queryClient.invalidateQueries({ queryKey: ['detailing-attachments', jobId] }),
      ]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  }

  const addTile = canDo('upload-attachment') ? (
    <label className="w-16 cursor-pointer">
      <input
        ref={inputRef}
        type="file"
        accept={ATTACHMENT_ACCEPT}
        multiple
        disabled={uploading}
        onChange={handleFiles}
        aria-label="Add attachments to this job"
        className="sr-only"
      />
      <span className="interactive flex size-16 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] text-neutral-400 hover:border-[var(--color-primary)] hover:text-[var(--color-primary-accessible)]">
        {uploading ? (
          <svg className="size-5 animate-spin" fill="none" viewBox="0 0 24 24" aria-hidden>
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v3a5 5 0 00-5 5H4z" />
          </svg>
        ) : (
          <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
          </svg>
        )}
        <span className="text-[9px] font-semibold uppercase tracking-label">
          {uploading ? 'Sending' : 'Add'}
        </span>
      </span>
    </label>
  ) : null;

  return <AttachmentGrid urls={urls} captions={captions} trailing={addTile} />;
}
