'use client';

import { useRef, useState } from 'react';
import { downsampleImage } from '@/lib/mobile/image';
import { enqueue } from '@/lib/offline/queue';
import { genId } from '@/lib/mobile/client';

export interface PickedPhoto {
  /** Resized, ready-to-upload blob wrapped as a File. */
  file: File;
  /** Object URL for preview — revoke on removal. */
  previewUrl: string;
}

interface MobilePhotoPickerProps {
  label?: string;
  value: PickedPhoto[];
  onChange: (photos: PickedPhoto[]) => void;
  disabled?: boolean;
}

/**
 * Multi-photo capture with client-side resize. Holds picked photos locally
 * (deferred upload) — the parent form uploads them after it has an id to
 * attach them to (e.g. a breakdown report id).
 */
export default function MobilePhotoPicker({
  label = 'Photos',
  value,
  onChange,
  disabled,
}: MobilePhotoPickerProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function handlePick(e: React.ChangeEvent<HTMLInputElement>) {
    setError('');
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    setBusy(true);
    try {
      const added: PickedPhoto[] = [];
      for (const f of files) {
        const blob = await downsampleImage(f);
        const mime = blob.type || f.type || 'image/jpeg';
        const file = new File([blob], f.name || 'photo.jpg', { type: mime });
        added.push({ file, previewUrl: URL.createObjectURL(blob) });
      }
      onChange([...value, ...added]);
    } catch {
      setError('Could not process image. Try another.');
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  function remove(idx: number) {
    const next = value.filter((_, i) => i !== idx);
    const removed = value[idx];
    if (removed) URL.revokeObjectURL(removed.previewUrl);
    onChange(next);
  }

  return (
    <div>
      <span className="label-section text-neutral-600">{label}</span>

      <div className="mt-2 grid grid-cols-3 gap-2">
        {value.map((p, idx) => (
          <div key={p.previewUrl} className="relative aspect-square overflow-hidden rounded-lg border border-neutral-200">
            {/* eslint-disable-next-line @next/next/no-img-element -- blob preview */}
            <img src={p.previewUrl} alt={`Attachment ${idx + 1}`} className="size-full object-cover" />
            <button
              type="button"
              onClick={() => remove(idx)}
              disabled={disabled}
              aria-label={`Remove photo ${idx + 1}`}
              className="absolute right-1 top-1 flex size-6 items-center justify-center rounded-full bg-black/60 text-white"
            >
              <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        ))}

        <label className="flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-neutral-300 bg-neutral-50 text-center text-[11px] text-neutral-500 transition-colors hover:border-[var(--color-primary)] hover:bg-white">
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            capture="environment"
            multiple
            onChange={handlePick}
            disabled={disabled || busy}
            className="sr-only"
          />
          {busy ? (
            <span>Processing…</span>
          ) : (
            <>
              <svg className="size-6 text-neutral-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
              </svg>
              <span>Add</span>
            </>
          )}
        </label>
      </div>

      {error && <p className="mt-2 text-xs font-medium text-red-600">{error}</p>}
    </div>
  );
}

/**
 * Detects a fetch-level network error (offline mid-request, DNS failure, etc.).
 * `fetch` rejects with a `TypeError` for these, distinct from an HTTP error
 * response (which resolves). Treated as "should queue".
 */
function isNetworkError(err: unknown): boolean {
  return err instanceof TypeError;
}

/**
 * Upload picked photos to the generic mobile photo endpoint, queueing any that
 * can't be sent right now so they survive offline + a page reload.
 *
 * Online path (identical to the previous behaviour): POST each resized blob as
 * multipart `photo` (+ optional sibling `fields`) and collect the returned
 * public URLs. Individual HTTP failures are skipped.
 *
 * Offline path: when `navigator.onLine` is false up front, OR a fetch throws a
 * network error mid-flight, the photo is ENQUEUED as a `PhotoUploadBody`
 * envelope (the Blob persists in IndexedDB across reloads) instead of being
 * lost. Queued photos contribute no URL to the return value — the caller's
 * record is created without them and the queued upload replays on reconnect.
 *
 * @returns the public URLs of photos uploaded online this call (may be empty).
 */
export async function uploadOrQueuePhotos(
  photos: PickedPhoto[],
  token: string,
  fields?: Record<string, string>,
): Promise<string[]> {
  if (photos.length === 0) return [];

  // Already offline → queue everything up front, skip the network round-trips.
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    await Promise.all(photos.map((p) => queuePhoto(p, fields)));
    return [];
  }

  // Concurrent uploads — serial round-trips made multi-photo submits slow on
  // mobile connections.
  const results = await Promise.all(
    photos.map(async (p) => {
      const form = new FormData();
      form.append('photo', p.file);
      for (const [key, value] of Object.entries(fields ?? {})) {
        form.append(key, value);
      }
      try {
        const res = await fetch('/api/mobile/photos', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          body: form,
        });
        const json = await res.json().catch(() => null);
        return res.ok && json?.success ? (json.data as string) : null;
      } catch (err) {
        // Connection dropped mid-upload — stash it rather than lose the photo.
        if (isNetworkError(err)) {
          await queuePhoto(p, fields);
        }
        return null;
      }
    }),
  );
  return results.filter((u): u is string => u !== null);
}

/** Enqueue one photo as a multipart-replayable envelope. */
async function queuePhoto(p: PickedPhoto, fields?: Record<string, string>): Promise<void> {
  await enqueue({
    id: genId(),
    url: '/api/mobile/photos',
    method: 'POST',
    kind: 'mobile-photo',
    createdAt: Date.now(),
    body: {
      blob: p.file,
      fieldName: 'photo',
      fileName: p.file.name || 'photo.jpg',
      ...(fields ? { fields } : {}),
    },
  });
}

/**
 * Upload picked photos to the generic mobile photo endpoint, attaching each to
 * the given breakdown report id. Returns the public URLs. Offline-tolerant:
 * when offline (or on a mid-flight network error) the photo is queued (with its
 * `reportId`) and replayed on reconnect — see {@link uploadOrQueuePhotos}.
 */
export async function uploadBreakdownPhotos(
  photos: PickedPhoto[],
  reportId: string,
  token: string,
): Promise<string[]> {
  return uploadOrQueuePhotos(photos, token, { reportId });
}
