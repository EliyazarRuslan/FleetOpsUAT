'use client';

import { useState, useRef } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';

interface PhotoUploadProps {
  vehicleId?: string;
  breakdownCaseId?: string;
  workshopJobId?: string;
  category: string;
  onUploaded?: (photo: { id: string; url: string }) => void;
  /** Query keys to invalidate after upload */
  invalidateKeys?: string[][];
}

interface UploadedPhoto {
  id: string;
  url: string;
  filename: string;
}

export default function PhotoUpload({
  vehicleId, breakdownCaseId, workshopJobId, category, onUploaded, invalidateKeys,
}: PhotoUploadProps) {
  const [preview, setPreview] = useState<string | null>(null);
  const [caption, setCaption] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();

  const upload = useMutation({
    mutationFn: async (file: File): Promise<UploadedPhoto> => {
      const form = new FormData();
      form.append('file', file);
      form.append('category', category);
      if (vehicleId) form.append('vehicleId', vehicleId);
      if (breakdownCaseId) form.append('breakdownCaseId', breakdownCaseId);
      if (workshopJobId) form.append('workshopJobId', workshopJobId);
      if (caption) form.append('caption', caption);

      const res = await fetch('/api/uploads', { method: 'POST', body: form });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Upload failed' }));
        throw new Error(err.error);
      }
      const json = await res.json();
      return json.data;
    },
    onSuccess: (data) => {
      onUploaded?.(data);
      setPreview(null);
      setCaption('');
      if (inputRef.current) inputRef.current.value = '';
      if (invalidateKeys) {
        for (const key of invalidateKeys) queryClient.invalidateQueries({ queryKey: key });
      }
    },
  });

  function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    // Preview
    const reader = new FileReader();
    reader.onload = () => setPreview(reader.result as string);
    reader.readAsDataURL(file);
  }

  function handleUpload() {
    const file = inputRef.current?.files?.[0];
    if (file) upload.mutate(file);
  }

  return (
    <div className="space-y-3">
      {/* Camera/file input — accept image, capture=environment for rear camera on mobile */}
      <div className="flex gap-2">
        <label className="flex-1 cursor-pointer">
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleFile}
            className="hidden"
          />
          <div className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border-2 border-dashed border-neutral-300 bg-neutral-50 px-4 py-3 text-sm text-neutral-500 hover:border-neutral-400 hover:bg-neutral-100 transition-colors">
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316z" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 12.75a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0zM18.75 10.5h.008v.008h-.008V10.5z" />
            </svg>
            Take photo or choose file
          </div>
        </label>
      </div>

      {/* Preview + caption + upload */}
      {preview && (
        <div className="rounded-xl border border-neutral-200 bg-white p-3 space-y-3">
          <img
            src={preview}
            alt="Preview"
            className="w-full max-h-48 object-cover rounded-lg"
          />
          <input
            type="text"
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Caption (optional)..."
            className="h-10 w-full rounded-xl border border-neutral-200 px-3 text-sm focus:border-charcoal focus:outline-none"
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleUpload}
              disabled={upload.isPending}
              className="min-h-[40px] flex-1 rounded-xl bg-charcoal px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50"
            >
              {upload.isPending ? 'Uploading...' : 'Upload Photo'}
            </button>
            <button
              type="button"
              onClick={() => { setPreview(null); setCaption(''); if (inputRef.current) inputRef.current.value = ''; }}
              className="min-h-[40px] rounded-xl border border-neutral-200 px-4 py-2 text-sm text-neutral-600 hover:bg-neutral-50"
            >
              Cancel
            </button>
          </div>
          {upload.isError && (
            <p className="text-xs text-red-600" role="alert">{upload.error.message}</p>
          )}
        </div>
      )}
    </div>
  );
}
