'use client';

import { useEffect, useRef, useState } from 'react';
import { downsampleImage } from '@/lib/mobile/image';
import type { PickedPhoto } from '@/lib/mobile/photoUpload';

export type { PickedPhoto } from '@/lib/mobile/photoUpload';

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

  async function handlePick(e: React.ChangeEvent<HTMLInputElement>) {
    setError('');
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    setBusy(true);
    try {
      const added: PickedPhoto[] = await Promise.all(
        files.map(async (f) => {
          const blob = await downsampleImage(f);
          const mime = blob.type || f.type || 'image/jpeg';
          const file = new File([blob], f.name || 'photo.jpg', { type: mime });
          // react-doctor-disable-next-line react-doctor/no-create-object-url-without-revoke -- tracked in createdUrlsRef and revoked in remove() on delete and in the unmount cleanup effect; the tool can't trace Set-based revocation
          const previewUrl = URL.createObjectURL(blob);
          createdUrlsRef.current.add(previewUrl);
          return { file, previewUrl };
        }),
      );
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
    if (removed) {
      URL.revokeObjectURL(removed.previewUrl);
      createdUrlsRef.current.delete(removed.previewUrl);
    }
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
