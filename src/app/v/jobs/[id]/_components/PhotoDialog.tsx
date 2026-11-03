'use client';

import { useEffect, useEffectEvent } from 'react';
import Dialog from '@/components/ui/Dialog';
import type { VendorJobPhoto } from '../../../_lib/types';
import { photoAlt } from '../_lib/photoAlt';

interface PhotoDialogProps {
  photos: VendorJobPhoto[];
  index: number | null;
  onIndexChange: (index: number) => void;
  onClose: () => void;
}

/**
 * Enlarged CCR photo. Dialog supplies the focus trap, Escape, backdrop close,
 * scroll lock and focus return; this adds ←/→ stepping and visible controls.
 */
export default function PhotoDialog({ photos, index, onIndexChange, onClose }: PhotoDialogProps) {
  const open = index !== null;
  const count = photos.length;

  const go = (delta: number) => {
    if (index === null || count < 2) return;
    onIndexChange((index + delta + count) % count);
  };
  // Effect event: the key listener always sees the current index without re-attaching.
  const step = useEffectEvent((delta: number) => go(delta));

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'ArrowRight') step(1);
      if (event.key === 'ArrowLeft') step(-1);
    };
    // Capture phase: Dialog stops arrow keys at the panel.
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [open]);

  const photo = index !== null ? photos[index] : undefined;
  return (
    <Dialog isOpen={open && !!photo} onClose={onClose} size="xl" ariaLabel="Photo viewer">
      {photo && index !== null && (
        <figure className="relative flex flex-col bg-charcoal">
          {/* eslint-disable-next-line @next/next/no-img-element -- cookie-authorised vendor photo proxy (see PhotoStrip) */}
          <img
            src={photo.url}
            alt={photoAlt(index, count)}
            width={1280}
            height={960}
            decoding="async"
            className="max-h-[75dvh] w-full object-contain"
          />
          <figcaption className="flex items-center justify-between gap-3 border-t-[3px] border-primary px-4 py-3 text-cream">
            <ViewerButton label="Previous photo" onClick={() => go(-1)} disabled={count < 2}>←</ViewerButton>
            <span className="font-mono text-mobile-support tabular-nums">
              {index + 1} / {count}
            </span>
            <div className="flex gap-2">
              <ViewerButton label="Next photo" onClick={() => go(1)} disabled={count < 2}>→</ViewerButton>
              <ViewerButton label="Close photo viewer" onClick={onClose}>✕</ViewerButton>
            </div>
          </figcaption>
        </figure>
      )}
    </Dialog>
  );
}

interface ViewerButtonProps {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}

function ViewerButton({ label, onClick, disabled = false, children }: ViewerButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className="flex size-11 items-center justify-center rounded-md border border-neutral-400 text-lg text-cream transition-colors duration-150 hover:border-primary hover:text-primary active:bg-charcoal-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-40"
    >
      <span aria-hidden>{children}</span>
    </button>
  );
}
