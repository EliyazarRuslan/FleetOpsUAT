'use client';

import { useRef, useState } from 'react';
import { downsampleImage } from '@/lib/mobile/image';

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
 * Upload picked photos to the generic mobile photo endpoint, attaching each to
 * the given breakdown report id. Returns the public URLs. Bearer auth is added
 * by the caller's fetch — here we POST multipart directly with the token.
 */
export async function uploadBreakdownPhotos(
  photos: PickedPhoto[],
  reportId: string,
  token: string,
): Promise<string[]> {
  // Concurrent uploads — serial round-trips made multi-photo submits slow
  // on mobile connections.
  const results = await Promise.all(
    photos.map(async (p) => {
      const form = new FormData();
      form.append('photo', p.file);
      form.append('reportId', reportId);
      const res = await fetch('/api/mobile/photos', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });
      const json = await res.json().catch(() => null);
      return res.ok && json?.success ? (json.data as string) : null;
    }),
  );
  return results.filter((u): u is string => u !== null);
}
