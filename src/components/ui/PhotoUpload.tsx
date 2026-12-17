'use client';

import { DISABLED_CONTROL, FOCUS_RING, FOCUS_RING_INSET } from './controlStates';
import { useState, useRef } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { thumbUrl } from '@/lib/media/thumbUrl';

interface PhotoUploadProps {
  vehicleId?: string;
  breakdownCaseId?: string;
  workshopJobId?: string;
  category: string;
  onUploaded?: (photo: { id: string; url: string }) => void;
  invalidateKeys?: string[][];
}

interface UploadedPhoto {
  id: string;
  url: string;
  filename: string;
}

interface PendingFile {
  file: File;
  preview: string;
  caption: string;
}

export default function PhotoUpload({
  vehicleId, breakdownCaseId, workshopJobId, category, onUploaded, invalidateKeys,
}: PhotoUploadProps) {
  const [pending, setPending] = useState<PendingFile[]>([]);
  const [uploaded, setUploaded] = useState<UploadedPhoto[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();

  const upload = useMutation({
    mutationFn: async (pf: PendingFile): Promise<UploadedPhoto> => {
      const form = new FormData();
      form.append('file', pf.file);
      form.append('category', category);
      if (vehicleId) form.append('vehicleId', vehicleId);
      if (breakdownCaseId) form.append('breakdownCaseId', breakdownCaseId);
      if (workshopJobId) form.append('workshopJobId', workshopJobId);
      if (pf.caption) form.append('caption', pf.caption);

      const res = await fetch('/api/uploads', { method: 'POST', body: form });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Upload failed' }));
        throw new Error(err.error);
      }
      return (await res.json()).data;
    },
    // Caller-provided cache keys are invalidated per upload so any list that
    // depends on photo state refreshes immediately.
    onSuccess: () => {
      if (!invalidateKeys) return;
      for (const key of invalidateKeys) queryClient.invalidateQueries({ queryKey: key });
    },
  });

  function handleFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (!files.length) return;

    const newPending: PendingFile[] = [];
    for (const file of files) {
      const reader = new FileReader();
      reader.onload = () => {
        newPending.push({ file, preview: reader.result as string, caption: '' });
        if (newPending.length === files.length) {
          setPending((prev) => [...prev, ...newPending]);
        }
      };
      reader.readAsDataURL(file);
    }
  }

  function updateCaption(idx: number, caption: string) {
    setPending((prev) => prev.map((p, i) => i === idx ? { ...p, caption } : p));
  }

  function removePending(idx: number) {
    setPending((prev) => prev.filter((_, i) => i !== idx));
  }

  async function handleUploadAll() {
    const settled = await Promise.allSettled(pending.map((pf) => upload.mutateAsync(pf)));
    const results: UploadedPhoto[] = [];
    for (const r of settled) {
      if (r.status === 'fulfilled') {
        results.push(r.value);
        onUploaded?.(r.value);
      }
    }
    setUploaded((prev) => [...prev, ...results]);
    setPending([]);
    if (inputRef.current) inputRef.current.value = '';
    if (invalidateKeys) {
      for (const key of invalidateKeys) queryClient.invalidateQueries({ queryKey: key });
    }
  }

  return (
    <div className="space-y-3">
      {/* File picker — multiple + camera */}
      <label className="block cursor-pointer">
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          capture="environment"
          multiple
          onChange={handleFiles}
          className="hidden"
        />
        <div className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border-2 border-dashed border-neutral-300 bg-neutral-50 px-4 py-3 text-sm text-neutral-500 hover:border-neutral-400 hover:bg-neutral-100 transition-colors">
          <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316z" />
            <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 12.75a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0zM18.75 10.5h.008v.008h-.008V10.5z" />
          </svg>
          Take photos or choose files
        </div>
      </label>

      {/* Already uploaded thumbnails */}
      {uploaded.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {uploaded.map((p, i) => (
            <a key={p.id} href={p.url} target="_blank" rel="noopener noreferrer" aria-label={`View uploaded photo ${i + 1}`} className={`block size-16 rounded-lg overflow-hidden border border-neutral-200 ${FOCUS_RING}`}>
              {/* eslint-disable-next-line @next/next/no-img-element -- runtime-uploaded thumbnail from arbitrary storage URL; not whitelisted for next/image optimization */}{/* react-doctor-disable-next-line react-doctor/nextjs-no-img-element -- runtime-uploaded thumbnail from arbitrary storage URL; not whitelisted for next/image optimization */}
              <img src={thumbUrl(p.url, 160)} alt="" width={64} height={64} loading="lazy" className="size-full object-cover" />
            </a>
          ))}
        </div>
      )}

      {/* Pending preview grid */}
      {pending.length > 0 && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {pending.map((pf, idx) => (
              <div
                key={`${pf.file.name}-${pf.file.lastModified}-${pf.file.size}`}
                className="relative rounded-xl border border-neutral-200 bg-surface-raised overflow-hidden"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- blob: URL preview from URL.createObjectURL; cannot be optimized by next/image */}{/* react-doctor-disable-next-line react-doctor/nextjs-no-img-element -- blob: URL preview from URL.createObjectURL; cannot be optimized by next/image */}
                <img src={pf.preview} alt="" className="w-full h-24 object-cover" />
                <button
                  type="button"
                  onClick={() => removePending(idx)}
                  aria-label="Remove"
                  className={`absolute top-1 right-1 flex size-8 lg:size-8 min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 items-center justify-center rounded-full bg-black/60 text-white text-xs hover:bg-black/80 ${FOCUS_RING_INSET}`}
                >
                  &times;
                </button>
                <input
                  type="text"
                  aria-label="Photo caption"
                  value={pf.caption}
                  onChange={(e) => updateCaption(idx, e.target.value)}
                  placeholder="Caption..."
                  className={`w-full border-t border-neutral-200 px-2 py-1.5 text-xs ${FOCUS_RING_INSET}`}
                />
              </div>
            ))}
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleUploadAll}
              disabled={upload.isPending}
              className={`dashboard-touch min-h-[40px] flex-1 rounded-md bg-inverse px-4 py-2 text-sm font-medium text-on-inverse hover:bg-inverse ${DISABLED_CONTROL} ${FOCUS_RING}`}
            >
              {upload.isPending ? `Uploading...` : `Upload ${pending.length} photo${pending.length > 1 ? 's' : ''}`}
            </button>
            <button
              type="button"
              onClick={() => { setPending([]); if (inputRef.current) inputRef.current.value = ''; }}
              className={`dashboard-touch min-h-[40px] rounded-md border border-neutral-200 px-4 py-2 text-sm text-neutral-600 hover:bg-neutral-50 ${FOCUS_RING}`}
            >
              Clear
            </button>
          </div>

          {upload.isError && (
            <p className="text-xs text-[var(--status-danger-fg)]" role="alert">{upload.error.message}</p>
          )}
        </div>
      )}
    </div>
  );
}
