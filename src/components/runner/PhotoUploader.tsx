'use client';

import { useRef, useState } from 'react';

export interface UploadedPhoto {
  kind: string;
  storageType: 'LOCAL' | 'ONEDRIVE';
  storagePath: string;
  attachmentRef: string;
  mimeType?: string;
  sizeBytes?: number;
  previewUrl: string;
}

interface Props {
  token: string;
  kind: string;
  label: string;
  hint?: string;
  required?: boolean;
  value: UploadedPhoto | null;
  onChange: (p: UploadedPhoto | null) => void;
  maxEdgePx?: number;
  maxQuality?: number;
}

const MAX_EDGE_DEFAULT = 1600;
const QUALITY_DEFAULT = 0.8;

async function downsampleImage(
  file: File,
  maxEdge: number,
  quality: number,
): Promise<Blob> {
  if (!file.type.startsWith('image/') || file.type === 'image/heic') {
    // HEIC not drawable in <canvas> reliably — send raw.
    return file;
  }
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return file;
  ctx.drawImage(bitmap, 0, 0, w, h);
  const blob: Blob = await new Promise((res, rej) =>
    canvas.toBlob(
      (b) => (b ? res(b) : rej(new Error('canvas.toBlob failed'))),
      'image/jpeg',
      quality,
    ),
  );
  return blob;
}

export default function PhotoUploader({
  token,
  kind,
  label,
  hint,
  required,
  value,
  onChange,
  maxEdgePx = MAX_EDGE_DEFAULT,
  maxQuality = QUALITY_DEFAULT,
}: Props) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  // Monotonic pick counter — a resolved upload only touches state if it is
  // still the latest pick, so a slow older request can't clobber a newer one.
  const pickSeqRef = useRef(0);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  async function handlePick(e: React.ChangeEvent<HTMLInputElement>): Promise<void> {
    setError('');
    const file = e.target.files?.[0];
    if (!file) return;
    const seq = ++pickSeqRef.current;
    setUploading(true);
    try {
      const compressed = await downsampleImage(file, maxEdgePx, maxQuality);
      const form = new FormData();
      form.append('kind', kind);
      const mime = compressed.type || file.type || 'image/jpeg';
      form.append('file', new File([compressed], file.name, { type: mime }));

      const res = await fetch(`/api/runner/${encodeURIComponent(token)}/upload`, {
        method: 'POST',
        body: form,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error || `Upload failed (HTTP ${res.status})`);
      }
      const json = await res.json().catch(() => ({}));
      if (!json.success) {
        throw new Error(json.error || `Upload failed (HTTP ${res.status})`);
      }
      const d = json.data;
      if (seq !== pickSeqRef.current) return;
      onChange({
        kind: d.kind,
        storageType: d.storageType,
        storagePath: d.storagePath,
        attachmentRef: d.attachmentRef,
        mimeType: d.mimeType,
        sizeBytes: d.sizeBytes,
        previewUrl: URL.createObjectURL(compressed),
      });
    } catch (err) {
      if (seq === pickSeqRef.current) {
        setError(err instanceof Error ? err.message : 'Upload failed');
      }
    } finally {
      // Ownership-aware update: only the latest pick may clear the busy flag.
      setUploading((prev) => (seq === pickSeqRef.current ? false : prev));
      if (seq === pickSeqRef.current && inputRef.current) inputRef.current.value = '';
    }
  }

  function clear(): void {
    if (value?.previewUrl) URL.revokeObjectURL(value.previewUrl);
    onChange(null);
    setError('');
  }

  return (
    <div>
      <div className="flex items-baseline justify-between">
        <span className="label-section text-[var(--color-gb-ink-soft)]">
          {label}
          {required && <span className="ml-1 text-[var(--color-gb-alert)]">*</span>}
        </span>
        {hint && <span className="text-2xs text-neutral-400">{hint}</span>}
      </div>

      {value ? (
        <div className="mt-2 space-y-2">
          {/* eslint-disable-next-line @next/next/no-img-element -- blob: URL preview from URL.createObjectURL; cannot be optimized by next/image */}
          <img
            src={value.previewUrl}
            alt={`${kind} preview`}
            className="max-h-56 w-full rounded-xl border border-neutral-200 object-contain"
          />
          <div className="flex items-center justify-between text-2xs text-neutral-500">
            <span>
              {value.mimeType} · {Math.round((value.sizeBytes ?? 0) / 1024)} KB
            </span>
            <button
              type="button"
              onClick={clear}
              className="interactive rounded-md border border-neutral-200 bg-white px-2 py-1 text-xs font-medium text-neutral-600 hover:bg-neutral-50"
            >
              Remove
            </button>
          </div>
        </div>
      ) : (
        <label className="mt-2 flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-neutral-300 bg-neutral-50 px-4 py-5 text-center text-sm text-neutral-500 transition-colors hover:border-[var(--color-primary)] hover:bg-white">
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handlePick}
            disabled={uploading}
            className="sr-only"
          />
          {uploading ? (
            <span className="font-medium">Uploading…</span>
          ) : (
            <>
              <svg className="size-6 text-neutral-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 12.75a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0zM18.75 10.5h.008v.008h-.008V10.5z" />
              </svg>
              <span className="font-medium">Take or choose a photo</span>
              <span className="text-2xs uppercase tracking-section text-neutral-400">Opens camera on mobile</span>
            </>
          )}
        </label>
      )}

      {error && (
        <p role="alert" className="mt-2 text-xs font-medium text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
