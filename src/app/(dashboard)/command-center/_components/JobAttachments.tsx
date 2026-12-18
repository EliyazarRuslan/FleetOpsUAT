'use client';

import { useEffect, useId, useRef, useState } from 'react';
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
import { isPdfFile } from '@/lib/agreementSigning/pdfCandidate';
import PendingUploads, { type PickedFile } from './PendingUploads';
import JobSigningSection from './agreementSigning/JobSigningSection';
import SigningBadge from './agreementSigning/SigningBadge';
import { ACTIVE_SIGNING_STATUSES, type SigningTile, type PlaceRequest } from './agreementSigning/types';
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

interface AttachmentListing {
  files: WebAttachment[];
  signings: SigningTile[];
}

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
  const [picked, setPicked] = useState<PickedFile[]>([]);
  const [signId, setSignId] = useState<string | null>(null);
  const panelId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const nextId = useRef(0);
  const [placeRequest, setPlaceRequest] = useState<PlaceRequest | null>(null);
  // Focus goes back to the toggle once it is enabled again (it is disabled while uploading).
  const refocus = useRef(false);
  useEffect(() => {
    if (!refocus.current || uploading || panelOpen) return;
    refocus.current = false;
    toggleRef.current?.focus();
  }, [uploading, panelOpen]);
  const queryClient = useQueryClient();
  const { canDo } = useModulePermissions('detailing');

  // Uploader/time for web-uploaded files only — mobile's static /uploads/
  // paths carry their metadata in workshop_scopes, so skip the fetch when the
  // job has no Photo-row attachments.
  const hasWebUploads = urls.some((u) => photoIdFromUploadUrl(u) !== null);
  const { data: listing, isPending: listingPending } = useQuery<AttachmentListing>({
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

  const signingOn = agreementSigningEnabledInBrowserBundle();
  const tiles = signingOn ? listing?.signings ?? [] : [];
  const tileByUrl = new Map(tiles.map(t => [`/api/uploads/${t.photoId}`, t]));
  const hasActiveSigning = tiles.some(t => ACTIVE_SIGNING_STATUSES.has(t.status));
  // Wait for the listing before offering the tickbox, so it never flashes on a job that already has one.
  const listingKnown = !hasWebUploads || listing !== undefined;
  const offerSigning = signingOn && signingEligible && listingKnown && !hasActiveSigning;

  // A signing's files are voided, not removed (the server refuses the detach). While the
  // listing loads it is unknown which web uploads belong to one, so their Remove waits.
  function hideRemoveFor(url: string): boolean {
    if (signingOn && hasWebUploads && listingPending && photoIdFromUploadUrl(url) !== null) return true;
    const t = tileByUrl.get(url);
    return !!t && t.status !== 'voided';
  }

  function closePanel() {
    setPanelOpen(false);
    setPicked([]);
    setSignId(null);
    refocus.current = true;
  }

  function addFiles(files: File[]) {
    const empty = files.filter(f => f.size === 0);
    const tooBig = files.filter(f => f.size > MAX_ATTACHMENT_BYTES);
    if (empty.length > 0) toast.error(`${empty.map(f => f.name).join(', ')}: ${empty.length === 1 ? 'the file is' : 'the files are'} empty.`);
    if (tooBig.length > 0) toast.error(`${tooBig.map(f => f.name).join(', ')}: over the 10 MB limit.`);
    const fresh: File[] = [];
    for (const f of files) {
      if (f.size === 0 || f.size > MAX_ATTACHMENT_BYTES) continue;
      if (picked.some(p => sameFile(p.file, f)) || fresh.some(p => sameFile(p, f))) continue;
      fresh.push(f);
    }
    const room = MAX_ATTACHMENTS_PER_REQUEST - picked.length;
    if (fresh.length > room) toast.error(`Too many files — upload up to ${MAX_ATTACHMENTS_PER_REQUEST} at a time.`);
    const added = fresh.slice(0, Math.max(0, room)).map(file => ({ id: `f${nextId.current++}`, file }));
    if (added.length > 0) setPicked(current => [...current, ...added]);
  }

  function removePicked(id: string) {
    setPicked(current => current.filter(p => p.id !== id));
    setSignId(current => (current === id ? null : current));
  }

  async function upload() {
    if (uploading || picked.length === 0) return;
    const files = picked.map(p => p.file);
    const index = picked.findIndex(p => p.id === signId);
    const signing = offerSigning && index >= 0 && isPdfFile(files[index]) ? index : null;
    setUploading(true);
    try {
      const outcome = await uploadJobAttachments(jobId, files, signing);
      for (const notice of outcome.notices) toast[notice.tone](notice.message);
      closePanel();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['detailing'] }),
        queryClient.invalidateQueries({ queryKey: ['detailing-attachments', jobId] }),
        queryClient.invalidateQueries({ queryKey: ['agreement-signing', jobId] }),
      ]);
      const signingId = outcome.signingId;
      if (signingId) setPlaceRequest(r => ({ seq: (r?.seq ?? 0) + 1, signingId }));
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
        ref={toggleRef}
        type="button"
        onClick={() => (panelOpen ? closePanel() : setPanelOpen(true))}
        disabled={uploading}
        aria-expanded={panelOpen}
        aria-controls={panelOpen ? panelId : undefined}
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
            accept={`${ATTACHMENT_ACCEPT},.pdf`}
            title="Drag files here"
            hint={`PDF or photos, up to ${MAX_ATTACHMENTS_PER_REQUEST} files, 10 MB each.`}
            disabled={uploading}
            onFiles={addFiles}
          />
          <PendingUploads
            files={picked}
            signId={signId}
            offerSigning={offerSigning}
            uploading={uploading}
            onRemove={removePicked}
            onSignIdChange={setSignId}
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
        hideRemove={url => hideRemoveFor(url)}
        renderTileExtra={url => { const t = tileByUrl.get(url); return t ? <div className="mt-1 min-w-0"><SigningBadge state={t} fit /></div> : null; }}
      >
        {signingOn && (
          <JobSigningSection
            jobId={jobId}
            tiles={tiles}
            canUpload={canDo('upload-attachment')}
            canVoid={canDo('void-agreement')}
            placeRequest={placeRequest}
          />
        )}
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
