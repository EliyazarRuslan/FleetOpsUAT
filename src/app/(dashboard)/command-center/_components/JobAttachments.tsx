'use client';

import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import CaseAttachments from '@/components/ui/case/CaseAttachments';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import Spinner from '@/components/ui/spinner';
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
import { checklistCaptionLabels, type ChecklistPhotos } from '@/lib/detailingChecklist';

interface JobAttachmentsProps {
  jobId: string;
  urls: string[];
  /** Raw pairs (array from the API or the JSON string the optimistic cache
   *  holds) — the source of the per-visit captions for mobile photos. */
  workshopScopes: WorkshopScopePair[] | string | null | undefined;
  /** Vehicle Checklist categorization — captions the tagged URLs
   *  "Checklist · Front/Back/OBU", overriding the visit caption. */
  checklistPhotos?: ChecklistPhotos;
  /** Names the photos in the lightbox, e.g. the job's plate. */
  vehicleNumber?: string | null;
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
export default function JobAttachments({ jobId, urls, workshopScopes, checklistPhotos, vehicleNumber }: JobAttachmentsProps) {
  const [uploading, setUploading] = useState(false);
  const [pendingRemove, setPendingRemove] = useState<string | null>(null);
  const [removingUrl, setRemovingUrl] = useState<string | null>(null);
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
  // Vehicle Checklist tags win over visit captions for the tagged URLs.
  if (checklistPhotos) {
    for (const [url, label] of Object.entries(checklistCaptionLabels(checklistPhotos))) {
      captions[url] = { ...captions[url], scope: label, at: captions[url]?.at ?? null };
    }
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

  async function confirmRemove() {
    const url = pendingRemove;
    if (!url) return;
    setPendingRemove(null);
    setRemovingUrl(url);
    try {
      const res = await fetch(`/api/detailing/${encodeURIComponent(jobId)}/attachments`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error ?? 'Remove failed');
      }
      const json = (await res.json()) as { success?: boolean; error?: string };
      if (!json.success) throw new Error(json.error ?? 'Remove failed');
      toast.success('Attachment removed');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['detailing'] }),
        queryClient.invalidateQueries({ queryKey: ['detailing-attachments', jobId] }),
      ]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Remove failed');
    } finally {
      setRemovingUrl(null);
    }
  }

  const addTile = canDo('upload-attachment') ? (
    <label className="relative inline-block cursor-pointer">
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
      {/* flat-allow: the add button keeps its dashed frame */}
      <span className="interactive inline-flex h-8 items-center gap-1.5 rounded-md border border-dashed border-[var(--color-control-border)] bg-surface-raised px-2.5 text-neutral-700 hover:border-ink hover:text-ink">
        {uploading ? (
          <Spinner size="sm" className="size-4" />
        ) : (
          <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
          </svg>
        )}
        <span className="text-sm font-medium">
          {uploading ? 'Uploading…' : 'Add attachments'}
        </span>
      </span>
    </label>
  ) : null;

  return (
    <>
      <CaseAttachments
        urls={urls}
        captions={captions}
        label={`${vehicleNumber?.trim() || 'Job'} attachments`}
        showTitle={false}
        emptyText="No attachments yet."
        onRemove={canDo('delete-attachment') ? setPendingRemove : undefined}
        removingUrl={removingUrl}
      >
        {addTile}
      </CaseAttachments>
      <ConfirmDialog
        open={pendingRemove !== null}
        onClose={() => setPendingRemove(null)}
        onConfirm={confirmRemove}
        title="Remove this attachment?"
        description="It disappears from the job for everyone (web and mobile). The file itself is kept for the audit trail."
        confirmLabel="Remove"
        variant="danger"
      />
    </>
  );
}
