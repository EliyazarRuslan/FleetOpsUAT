'use client';

import { useEffect, useRef, useState } from 'react';
import Dialog from '@/components/ui/Dialog';
import InAppCamera from './InAppCamera';
import PickedPhotoReview from './PickedPhotoReview';
import EvidenceWord from './kit/EvidenceWord';
import { EVIDENCE_STATUS } from '@/lib/mobile/statusLanguage';
import { canUseInAppCamera } from '@/lib/mobile/camera';
import { downsampleImage } from '@/lib/mobile/image';
import { readVideoDuration, validateVideoPick } from '@/lib/mobile/video';
import { formatDuration, mediaKindOf, VIDEO_MAX_SECONDS } from '@/lib/mediaKind';
import type { PickedPhoto } from '@/lib/mobile/photoUpload';

export type { PickedPhoto } from '@/lib/mobile/photoUpload';

interface MobilePhotoPickerProps {
  label?: string;
  value: PickedPhoto[];
  onChange: (photos: PickedPhoto[]) => void;
  disabled?: boolean;
  /** Offer "Record Video" and accept videos from the gallery. Default true. */
  allowVideo?: boolean;
  /** When the picks leave the phone, shown beside the "On this phone" count. */
  pendingHint?: string;
  /**
   * Image re-encode step. Default: the generic 1600 px downsample. Vehicle-
   * condition marks pass `normalizeConditionPhoto` (2560 px JPEG for stamping).
   */
  prepareImage?: (file: File) => Promise<Blob>;
  /**
   * Caller-rendered tiles shown in the grid before the Add tile, instead of the
   * picker's own thumbnails + "On this phone" line (for callers that upload at
   * pick time and track each photo's state themselves).
   */
  picks?: React.ReactNode;
}

type Source = 'photo' | 'video' | 'gallery' | 'burst';

/** Shots per in-app camera session — keeps a burst from swamping one upload batch. */
const BURST_MAX_SHOTS = 20;

/** One picked file after the async prep step (decode / downsample), before validation. */
type Prepared =
  | { f: File; kind: 'video'; durationSec: number | null }
  | { f: File; kind: 'image'; blob: Blob | null };

async function prepare(f: File, prepareImage: ((file: File) => Promise<Blob>) | undefined): Promise<Prepared> {
  if (mediaKindOf(f.type, f.name) === 'video') {
    return { f, kind: 'video', durationSec: await readVideoDuration(f) };
  }
  try {
    return { f, kind: 'image', blob: await (prepareImage ?? downsampleImage)(f) };
  } catch {
    return { f, kind: 'image', blob: null };
  }
}

/**
 * Multi-attachment capture with client-side image resize. Tapping "Add"
 * offers the camera (photo or video) or the phone's photo app (photos and
 * videos). Holds picked files locally (deferred upload) — the parent form
 * uploads them once it has an id to attach them to (e.g. a breakdown report).
 *
 * Videos are validated at pick time (count / size / duration — see
 * lib/mobile/video.ts); images are downsampled to 1600px JPEG as before.
 */
export default function MobilePhotoPicker({
  label = 'Photos',
  value,
  onChange,
  disabled,
  allowVideo = true,
  pendingHint = 'Sent when you submit.',
  prepareImage,
  picks,
}: MobilePhotoPickerProps) {
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [reviewIdx, setReviewIdx] = useState<number | null>(null);
  const burstAvailable = canUseInAppCamera();

  // Object URLs this component created. `remove` revokes on explicit removal;
  // this set catches the rest so unmount can free any still-live previews.
  // Lazy init — a plain useRef(new Set()) would rebuild and discard the Set
  // on every render.
  const createdUrlsRef = useRef<Set<string>>(null!);
  if (createdUrlsRef.current === null) createdUrlsRef.current = new Set();
  useEffect(
    () => () => {
      for (const url of createdUrlsRef.current) URL.revokeObjectURL(url);
      createdUrlsRef.current.clear();
    },
    [],
  );

  const open = (source: Source) => {
    setSheetOpen(false);
    if (source === 'burst') {
      setCameraOpen(true);
      return;
    }
    const refs = { photo: photoInputRef, video: videoInputRef, gallery: galleryInputRef };
    refs[source].current?.click();
  };

  async function handlePick(e: React.ChangeEvent<HTMLInputElement>) {
    const input = e.target;
    await addFiles(Array.from(input.files ?? []));
    input.value = '';
  }

  /** Shared intake for native picks and in-app camera shots. */
  async function addFiles(files: File[]) {
    setError('');
    if (files.length === 0) return;
    setBusy(true);
    try {
      // Decode / downsample every file in parallel, then validate in order so
      // the per-section video count is deterministic.
      const prepared = await Promise.all(files.map((f) => prepare(f, prepareImage)));
      const added: PickedPhoto[] = [];
      const problems: string[] = [];
      let videoCount = value.filter((p) => p.kind === 'video').length;
      const track = (url: string) => {
        createdUrlsRef.current.add(url);
        return url;
      };

      for (const item of prepared) {
        const { f } = item;
        if (item.kind === 'video') {
          if (!allowVideo) {
            problems.push(`${f.name || 'Video'}: videos are not accepted here.`);
            continue;
          }
          const problem = validateVideoPick({ sizeBytes: f.size, durationSec: item.durationSec, existingVideos: videoCount });
          if (problem) {
            problems.push(problem);
            continue;
          }
          // react-doctor-disable-next-line react-doctor/no-create-object-url-without-revoke -- tracked in createdUrlsRef; revoked in remove() and on unmount
          added.push({ file: f, previewUrl: track(URL.createObjectURL(f)), kind: 'video', durationSec: item.durationSec ?? undefined });
          videoCount++;
          continue;
        }
        if (!item.blob) {
          problems.push(`${f.name || 'Image'}: could not process. Try another.`);
          continue;
        }
        const mime = item.blob.type || f.type || 'image/jpeg';
        const file = new File([item.blob], f.name || 'photo.jpg', { type: mime, lastModified: f.lastModified });
        // react-doctor-disable-next-line react-doctor/no-create-object-url-without-revoke -- tracked in createdUrlsRef; revoked in remove() and on unmount
        added.push({ file, previewUrl: track(URL.createObjectURL(item.blob)), kind: 'image' });
      }

      if (added.length > 0) onChange([...value, ...added]);
      if (problems.length > 0) setError(problems.join(' '));
    } finally {
      setBusy(false);
    }
  }

  function remove(idx: number) {
    const next = value.filter((_, i) => i !== idx);
    const removed = value[idx];
    if (removed) {
      URL.revokeObjectURL(removed.previewUrl);
      createdUrlsRef.current.delete(removed.previewUrl);
    }
    onChange(next);
  }

  const hiddenInput = 'sr-only';

  return (
    <div>
      <span className="label-section text-neutral-600">{label}</span>

      <div className="mt-2 grid grid-cols-3 gap-2">
        <PickTiles picks={picks} value={value} disabled={disabled} onReview={setReviewIdx} onRemove={remove} />

        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          disabled={disabled || busy}
          aria-haspopup="dialog"
          aria-expanded={sheetOpen}
          className="flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-neutral-300 bg-neutral-50 text-center text-mobile-label text-neutral-600 transition-colors hover:border-[var(--color-primary)] hover:bg-white disabled:cursor-default disabled:opacity-60"
        >
          {busy ? (
            <span>Processing…</span>
          ) : (
            <>
              <svg className="size-6 text-neutral-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
              </svg>
              <span>Add</span>
            </>
          )}
        </button>
      </div>

      <PendingLine count={value.length} hint={pendingHint} hidden={picks !== undefined} />

      <PickedPhotoReview
        photos={value}
        index={reviewIdx}
        label={label}
        disabled={disabled}
        onClose={() => setReviewIdx(null)}
        onRemove={(i) => {
          remove(i);
          setReviewIdx(null);
        }}
        onRetake={(i) => {
          remove(i);
          setReviewIdx(null);
          setSheetOpen(true);
        }}
      />

      {/* Hidden inputs — one per source so `capture` (camera) and the gallery
          chooser (no capture) can coexist. */}
      <input ref={photoInputRef} type="file" accept="image/*" capture="environment" multiple onChange={handlePick} disabled={disabled || busy} className={hiddenInput} aria-label="Take photo" tabIndex={-1} />
      {allowVideo && (
        <input ref={videoInputRef} type="file" accept="video/*" capture="environment" onChange={handlePick} disabled={disabled || busy} className={hiddenInput} aria-label="Record video" tabIndex={-1} />
      )}
      <input ref={galleryInputRef} type="file" accept={allowVideo ? 'image/*,video/*' : 'image/*'} multiple onChange={handlePick} disabled={disabled || busy} className={hiddenInput} aria-label="Choose from gallery" tabIndex={-1} />

      <Dialog isOpen={sheetOpen} onClose={() => setSheetOpen(false)} variant="sheet-bottom" size="sm" ariaLabel={`Add to ${label}`}>
        <div className="p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <p className="label-section px-2 pb-2 text-neutral-500">Add to {label}</p>
            {burstAvailable && (
              <SheetAction icon="M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316zM16.5 12.75a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0z" label="Take Photos" hint="Several shots, one go" onClick={() => open('burst')} />
            )}
            <SheetAction icon="M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316zM16.5 12.75a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0z" label="Take Photo" hint="One shot, phone camera" onClick={() => open('photo')} />
            {allowVideo && (
              <SheetAction icon="M15.75 10.5l4.72-4.72a.75.75 0 011.28.53v11.38a.75.75 0 01-1.28.53l-4.72-4.72M4.5 18.75h9a2.25 2.25 0 002.25-2.25v-9a2.25 2.25 0 00-2.25-2.25h-9A2.25 2.25 0 002.25 7.5v9a2.25 2.25 0 002.25 2.25z" label="Record Video" hint={`Up to ${VIDEO_MAX_SECONDS}s`} onClick={() => open('video')} />
            )}
            <SheetAction icon="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909M3.75 21h16.5A2.25 2.25 0 0022.5 18.75V5.25A2.25 2.25 0 0020.25 3H3.75A2.25 2.25 0 001.5 5.25v13.5A2.25 2.25 0 003.75 21z" label="Choose from Gallery" hint={allowVideo ? 'Photos & videos' : 'Photos'} onClick={() => open('gallery')} />
            <button type="button" onClick={() => setSheetOpen(false)} className="interactive mt-1 h-11 w-full rounded-full text-sm font-semibold text-neutral-600">
              Cancel
            </button>
        </div>
      </Dialog>

      {cameraOpen && (
        <InAppCamera
          maxShots={BURST_MAX_SHOTS}
          onCancel={() => setCameraOpen(false)}
          onDone={(files) => {
            setCameraOpen(false);
            void addFiles(files);
          }}
        />
      )}

      {error && <p className="mt-2 text-xs font-medium text-red-600">{error}</p>}
    </div>
  );
}

/** One picked (not yet sent) attachment: tap to review, corner ✕ (44px) to remove. */
function PickedThumb({
  photo: p,
  idx,
  disabled,
  onReview,
  onRemove,
}: {
  photo: PickedPhoto;
  idx: number;
  disabled?: boolean;
  onReview: () => void;
  onRemove: () => void;
}) {
  return (
    <div className="relative aspect-square overflow-hidden rounded-lg border border-neutral-200 bg-black/5">
      <button
        type="button"
        onClick={onReview}
        aria-label={`Review ${p.kind === 'video' ? 'video' : 'photo'} ${idx + 1}`}
        className="interactive block size-full"
      >
        {p.kind === 'video' ? (
          <>
            <video src={p.previewUrl} className="size-full object-cover" muted playsInline preload="metadata" aria-label={`Video ${idx + 1}`} />
            <span className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/70 to-transparent px-1.5 pb-1 pt-4 text-[10px] font-semibold text-white">
              <svg className="size-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M8 5v14l11-7z" /></svg>
              {p.durationSec != null && <span className="tabular-nums">{formatDuration(p.durationSec)}</span>}
            </span>
          </>
        ) : (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- blob preview */}
            <img src={p.previewUrl} alt={`Attachment ${idx + 1}`} className="size-full object-cover" />
          </>
        )}
      </button>
      <button
        type="button"
        onClick={onRemove}
        disabled={disabled}
        aria-label={`Remove ${p.kind === 'video' ? 'video' : 'photo'} ${idx + 1}`}
        // 44px hit area; the visible dot stays small via the inner span.
        className="absolute right-0 top-0 flex size-11 items-center justify-center text-white"
      >
        <span className="flex size-7 items-center justify-center rounded-full bg-black/60">
          <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </span>
      </button>
    </div>
  );
}

/** The caller's own tiles when given, else the picker's thumbnails. */
function PickTiles({
  picks,
  value,
  disabled,
  onReview,
  onRemove,
}: {
  picks: React.ReactNode;
  value: PickedPhoto[];
  disabled?: boolean;
  onReview: (idx: number) => void;
  onRemove: (idx: number) => void;
}) {
  if (picks !== undefined) return <>{picks}</>;
  return value.map((p, idx) => (
    <PickedThumb key={p.previewUrl} photo={p} idx={idx} disabled={disabled} onReview={() => onReview(idx)} onRemove={() => onRemove(idx)} />
  ));
}

/** "N On this phone — Sent when you …" under the picks; nothing when empty or hidden. */
function PendingLine({ count, hint, hidden }: { count: number; hint: string; hidden?: boolean }) {
  if (count === 0 || hidden) return null;
  return (
    <p className="mt-2 flex flex-wrap items-center gap-2">
      <EvidenceWord word={EVIDENCE_STATUS['on-phone']} count={count} />
      <span className="text-mobile-label text-neutral-600">{hint}</span>
    </p>
  );
}

function SheetAction({ icon, label, hint, onClick }: { icon: string; label: string; hint: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="interactive flex h-14 w-full items-center gap-3 rounded-xl px-3 text-left hover:bg-[var(--color-cream)]"
    >
      <span className="flex size-10 items-center justify-center rounded-full bg-[var(--color-primary)]/15 text-[var(--color-primary-dark,#b47500)]">
        <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d={icon} />
        </svg>
      </span>
      <span className="flex flex-col">
        <span className="text-sm font-semibold text-charcoal">{label}</span>
        <span className="text-mobile-label text-neutral-600">{hint}</span>
      </span>
    </button>
  );
}
