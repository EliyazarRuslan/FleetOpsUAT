'use client';

import Image from '@/components/security/CspImage';
import React, { useRef, useState, useCallback, useEffect } from 'react';
import Spinner from '@/components/ui/spinner';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { useLockBodyScroll } from '@/hooks/useLockBodyScroll';

interface PhotoCaptureProps {
  photoType: string;
  label: string;
  existingUrl?: string;
  existingPhotoId?: number;
  inspectionId: number;
  onUploaded: () => void;
  editable?: boolean;
}

function Lightbox({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
  useLockBodyScroll();
  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') onClose(); }
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); };
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm animate-fade-in"
      onClick={onClose}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
      // react-doctor-disable-next-line react-doctor/prefer-html-dialog -- fullscreen dark media viewer (bg-black/80, object-contain at natural aspect); the app Dialog primitive's white rounded max-w panel is the wrong shell here, and the repo intentionally avoids native <dialog> (see components/ui/Dialog.tsx). Provides its own Escape + backdrop dismiss + body scroll lock.
      role="dialog"
      aria-modal="true"
      aria-label="Photo lightbox"
    >
      <button type="button" onClick={onClose} aria-label="Close lightbox" className="touch-hit absolute top-4 right-4 size-10 bg-white/10 hover:bg-white/20 rounded-full flex items-center justify-center text-white z-10">
        <svg className="size-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
      </button>
      <div
        className="relative max-w-[90vw] max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
        role="presentation"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- runtime user-uploaded photo from arbitrary storage URL; not optimizable via next/image */}{/* react-doctor-disable-next-line react-doctor/nextjs-no-img-element -- src is a FileReader data-URL preview or an arbitrary /uploads storage URL, shown at natural aspect (object-contain, full-viewport); next/image's sized-container model does not fit and adds no value */}
        <img src={src} alt={alt} loading="lazy" decoding="async" className="max-w-full max-h-[90vh] rounded-lg object-contain" />
        <p className="text-center text-white/70 text-sm mt-2">{alt}</p>
      </div>
    </div>
  );
}

export default function PhotoCapture({
  photoType,
  label,
  existingUrl,
  existingPhotoId,
  inspectionId,
  onUploaded,
  editable = true,
}: PhotoCaptureProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  // react-doctor-disable-next-line react-doctor/prefer-useReducer -- photo capture has independent UI slices (upload/delete progress, preview, lightbox, confirm); each owns its own update path
  const [uploading, setUploading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [preview, setPreview] = useState<string | null>(existingUrl || null);
  const [error, setError] = useState('');
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => setPreview(reader.result as string);
    reader.readAsDataURL(file);

    setUploading(true);
    setError('');

    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('photo_type', photoType);

      const res = await fetch(`/api/inspections/${inspectionId}/photos`, {
        method: 'POST',
        body: formData,
      });

      if (!res.ok) throw new Error('Upload failed');
      onUploaded();
    } catch {
      setError('Upload failed. Tap to retry.');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const handleDeleteClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!existingPhotoId) return;
    setConfirmDeleteOpen(true);
  };

  const handleDeleteConfirm = async () => {
    if (!existingPhotoId) return;
    setConfirmDeleteOpen(false);
    setDeleting(true);
    try {
      const res = await fetch(`/api/inspections/${inspectionId}/photos?photoId=${existingPhotoId}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setPreview(null);
        onUploaded();
      }
    } catch {
      // silently fail
    } finally {
      setDeleting(false);
    }
  };

  const handleTileActivate = useCallback(() => {
    if (uploading || deleting) return;
    if (preview && !editable) {
      setLightboxOpen(true);
    } else if (!preview && editable) {
      inputRef.current?.click();
    }
  }, [uploading, deleting, preview, editable]);

  const placeholderBody = (
    <>
      <svg className="size-8 text-decor" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
      </svg>
      <span className="text-xs">Tap to capture</span>
    </>
  );

  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-medium text-neutral-600 truncate">{label}</span>
      {/* flat-allow: photo thumbnail slot */}
      <div className="relative aspect-[4/3] rounded-lg border-2 border-dashed border-neutral-300 bg-neutral-50 overflow-hidden hover:border-primary transition-colors touch-manipulation">
        {preview ? (
          <>
            <Image src={preview} alt={label} fill unoptimized sizes="(max-width: 768px) 100vw, 33vw" className="object-cover" />
            {editable ? (
              <>
                {/* Enlarge button */}
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); setLightboxOpen(true); }}
                  // flat-allow: round control floating over the photo
                  className="touch-hit absolute bottom-1 left-1 size-7 after:translate-x-1 after:-translate-y-1 bg-black/50 hover:bg-black/70 text-white rounded-full flex items-center justify-center shadow-md transition-colors z-10"
                  aria-label="Enlarge photo"
                  title="Enlarge photo"
                >
                  <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0zM10 7v3m0 0v3m0-3h3m-3 0H7" />
                  </svg>
                </button>
                {!uploading && !deleting && (
                  <>
                    {/* Replace overlay */}
                    <button
                      type="button"
                      className="dashboard-touch absolute inset-0 bg-black/0 hover:bg-black/30 flex items-center justify-center opacity-0 hover:opacity-100 focus-visible:opacity-100 transition"
                      onClick={(e) => { e.stopPropagation(); inputRef.current?.click(); }}
                      aria-label={`Replace ${label} photo`}
                    >
                      <span className="text-white text-xs font-medium bg-black/50 px-2 py-1 rounded">Replace</span>
                    </button>
                    {/* Delete button */}
                    <button
                      type="button"
                      onClick={handleDeleteClick}
                      // flat-allow: round control floating over the photo
                      className="touch-hit absolute top-1 right-1 size-7 after:-translate-x-1 after:translate-y-1 bg-red-500 hover:bg-red-600 text-white rounded-full flex items-center justify-center shadow-md transition-colors z-10"
                      aria-label="Delete photo"
                      title="Delete photo"
                    >
                      <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                      </svg>
                    </button>
                  </>
                )}
              </>
            ) : (
              /* Read-only: the whole tile opens the lightbox; enlarge icon shown bottom-left. */
              <button
                type="button"
                onClick={() => setLightboxOpen(true)}
                className="dashboard-touch absolute inset-0"
                aria-label="Enlarge photo"
                title="Enlarge photo"
              >
                {/* flat-allow: round badge floating over the photo */}
                <span className="absolute bottom-1 left-1 size-7 bg-black/50 text-white rounded-full flex items-center justify-center shadow-md">
                  <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0zM10 7v3m0 0v3m0-3h3m-3 0H7" />
                  </svg>
                </span>
              </button>
            )}
          </>
        ) : editable ? (
          <button
            type="button"
            onClick={handleTileActivate}
            className="dashboard-touch absolute inset-0 flex flex-col items-center justify-center gap-1 text-neutral-500"
            aria-label={`${label} photo — tap to capture`}
          >
            {placeholderBody}
          </button>
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-neutral-500">
            {placeholderBody}
          </div>
        )}
        {(uploading || deleting) && (
          <div className="absolute inset-0 bg-surface-raised/80 flex items-center justify-center">
            <Spinner size="md" />
          </div>
        )}
      </div>
      {error && <p className="text-xs text-[var(--status-danger-fg)]">{error}</p>}
      <input
        ref={inputRef}
        type="file"
        aria-label={`${label} photo`}
        accept="image/*"
        capture="environment"
        onChange={handleFileChange}
        className="hidden"
      />
      {lightboxOpen && preview && (
        <Lightbox src={preview} alt={label} onClose={() => setLightboxOpen(false)} />
      )}
      <ConfirmDialog
        open={confirmDeleteOpen}
        onClose={() => setConfirmDeleteOpen(false)}
        onConfirm={handleDeleteConfirm}
        title="Delete this photo?"
        description="This action cannot be undone."
        confirmLabel="Delete"
        variant="danger"
      />
    </div>
  );
}
