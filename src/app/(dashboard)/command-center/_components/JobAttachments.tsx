'use client';

import { useId, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import CaseAttachments from '@/components/ui/case/CaseAttachments';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import FileDropPanel from '@/components/ui/FileDropPanel';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import {
  ATTACHMENT_ACCEPT,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS_PER_REQUEST,
  photoIdFromUploadUrl,
} from '@/lib/detailingAttachments';
import { agreementSigningEnabledInBrowserBundle } from '@/lib/agreementSigning/flag';
import { uploadJobAttachments } from '../_lib/uploadJobAttachments';
import PendingUploads, { isPdfFile } from './PendingUploads';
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
  /** Open Rental or Open-Close job: a PDF may be sent to the CCR phone for signature. */
  signingEligible?: boolean;
}

interface WebAttachment {
  url: string;
  mimeType: string | null;
  uploadedBy: string | null;
  uploadedAt: string | null;
}

interface SigningTile {
  signingId: string;
  status: string;
}

interface AttachmentListing {
  files: WebAttachment[];
  signings: SigningTile[];
}

const ACTIVE_SIGNING = new Set(['placing', 'awaiting', 'signed', 'unable']);
const sameFile = (a: File, b: File) => a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;

/**
 * The expanded job card's ATTACHMENT section: every file on the job, captioned
 * by visit (mobile captures) or by uploader (web uploads), plus the add tile
 * for users allowed to contribute from the web.
 */
export default function JobAttachments({
  jobId, urls, workshopScopes, checklistPhotos, vehicleNumber, signingEligible = false,
}: JobAttachmentsProps) {
  const [uploading, setUploading] = useState(false);
  const [pendingRemove, setPendingRemove] = useState<string | null>(null);
  const [removingUrl, setRemovingUrl] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [picked, setPicked] = useState<File[]>([]);
  const [signIndex, setSignIndex] = useState<number | null>(null);
  const panelId = useId();
  const queryClient = useQueryClient();
  const { canDo } = useModulePermissions('detailing');

  // Uploader/time for web-uploaded files only — mobile's static /uploads/
  // paths carry their metadata in workshop_scopes, so skip the fetch when the
  // job has no Photo-row attachments.
  const hasWebUploads = urls.some((u) => photoIdFromUploadUrl(u) !== null);
  const { data: listing } = useQuery<AttachmentListing>({
    // Own key under the shared prefix: this listing also carries signing tiles.
    queryKey: ['detailing-attachments', jobId, 'job-card'],
    queryFn: async () => {
      const res = await fetch(`/api/detailing/${encodeURIComponent(jobId)}/attachments`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error ?? 'Failed to load attachments');
      }
      const json = await res.json();
      if (!json.success) throw new Error(json.error ?? 'Failed to load attachments');
      return { files: json.data as WebAttachment[], signings: (json.signings ?? []) as SigningTile[] };
    },
    enabled: hasWebUploads,
    staleTime: 60_000,
  });

  const captions: Record<string, PhotoCaption> = { ...photoCaptionMap(workshopScopes) };
  for (const a of listing?.files ?? []) {
    captions[a.url] = { scope: null, at: a.uploadedAt, by: a.uploadedBy, mimeType: a.mimeType };
  }
  // Vehicle Checklist tags win over visit captions for the tagged URLs.
  if (checklistPhotos) {
    for (const [url, label] of Object.entries(checklistCaptionLabels(checklistPhotos))) {
      captions[url] = { ...captions[url], scope: label, at: captions[url]?.at ?? null };
    }
  }

  const hasActiveSigning = (listing?.signings ?? []).some(t => ACTIVE_SIGNING.has(t.status));
  const offerSigning = agreementSigningEnabledInBrowserBundle() && signingEligible && !hasActiveSigning;

  function closePanel() {
    setPanelOpen(false);
    setPicked([]);
    setSignIndex(null);
  }

  function addFiles(files: File[]) {
    const tooBig = files.filter(f => f.size > MAX_ATTACHMENT_BYTES);
    if (tooBig.length > 0) toast.error(`${tooBig.map(f => f.name).join(', ')}: over the 10 MB limit.`);
    const fresh = files.filter(f => f.size <= MAX_ATTACHMENT_BYTES && !picked.some(p => sameFile(p, f)));
    const room = MAX_ATTACHMENTS_PER_REQUEST - picked.length;
    if (fresh.length > room) toast.error(`Too many files — upload up to ${MAX_ATTACHMENTS_PER_REQUEST} at a time.`);
    if (room > 0 && fresh.length > 0) setPicked([...picked, ...fresh.slice(0, room)]);
  }

  function removePicked(index: number) {
    setPicked(picked.filter((_, i) => i !== index));
    if (signIndex === index) setSignIndex(null);
    else if (signIndex !== null && signIndex > index) setSignIndex(signIndex - 1);
  }

  async function upload() {
    if (picked.length === 0) return;
    const signing = offerSigning && signIndex !== null && picked[signIndex] && isPdfFile(picked[signIndex]) ? signIndex : null;
    setUploading(true);
    try {
      const outcome = await uploadJobAttachments(jobId, picked, signing);
      for (const notice of outcome.notices) toast[notice.tone](notice.message);
      closePanel();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['detailing'] }),
        queryClient.invalidateQueries({ queryKey: ['detailing-attachments', jobId] }),
        ...(outcome.signingStarted ? [queryClient.invalidateQueries({ queryKey: ['agreement-signing', jobId] })] : []),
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
    <div className="flex w-full flex-col gap-3">
      <button
        type="button"
        onClick={() => (panelOpen ? closePanel() : setPanelOpen(true))}
        disabled={uploading}
        aria-expanded={panelOpen}
        aria-controls={panelId}
        // flat-allow: the add button keeps its dashed frame
        className="interactive dashboard-touch inline-flex h-8 w-fit items-center gap-1.5 rounded-md border border-dashed border-[var(--color-control-border)] bg-surface-raised px-2.5 text-neutral-700 hover:border-ink hover:text-ink"
      >
        <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
        </svg>
        <span className="text-sm font-medium">Add attachments</span>
      </button>
      {panelOpen && (
        <div id={panelId} className="flex flex-col gap-3">
          <FileDropPanel
            accept={ATTACHMENT_ACCEPT}
            maxFiles={MAX_ATTACHMENTS_PER_REQUEST}
            title="Drag files here"
            hint={`PDF or photos, up to ${MAX_ATTACHMENTS_PER_REQUEST} files, 10 MB each.`}
            disabled={uploading}
            onFiles={addFiles}
          />
          <PendingUploads
            files={picked}
            signIndex={signIndex}
            offerSigning={offerSigning}
            uploading={uploading}
            onRemove={removePicked}
            onSignIndexChange={setSignIndex}
            onUpload={upload}
            onCancel={closePanel}
          />
        </div>
      )}
    </div>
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
