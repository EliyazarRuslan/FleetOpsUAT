'use client';

import { useEffect, useEffectEvent } from 'react';
import Dialog from '@/components/ui/Dialog';
import { MediaFull } from '@/components/ui/MediaThumb';

interface PhotoLightboxProps {
  photos: readonly string[];
  /** Index of the open photo, or null when closed. */
  index: number | null;
  onIndexChange: (index: number) => void;
  onClose: () => void;
  /** Used for the dialog name and alt text, e.g. "Workshop check-in". */
  label: string;
  /** Optional caption per photo (same order as `photos`), e.g. "12 Oct 2026 · SGA1234A". */
  captions?: readonly (string | undefined)[];
}

/**
 * Enlarged photo view. Dialog handles Escape, backdrop click, the focus trap
 * and the scroll lock; this adds a visible close button and left/right
 * stepping through the event's photos.
 */
export default function PhotoLightbox({ photos, index, onIndexChange, onClose, label, captions }: PhotoLightboxProps) {
  const open = index !== null;
  const count = photos.length;

  // An effect event so stepping always sees the current index without the
  // key listener detaching and re-attaching on every photo change.
  const step = useEffectEvent((delta: number) => {
    if (index === null || count < 2) return;
    onIndexChange((index + delta + count) % count);
  });

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'ArrowRight') step(1);
      if (event.key === 'ArrowLeft') step(-1);
    };
    // Capture phase: Dialog stops arrow keys at the panel, so a bubbling
    // listener would miss them whenever a button inside has focus.
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [open]);

  return (
    <Dialog isOpen={open} onClose={onClose} variant="modal" size="xl" ariaLabel={`${label} — photo viewer`}>
      {open && (
        <div className="relative flex items-center justify-center bg-neutral-900 p-2">
          <MediaFull url={photos[index]} alt={[`${label} — attachment ${index + 1} of ${count}`, captions?.[index]].filter(Boolean).join(', ')} />
          {captions?.[index] && (
            <p className="absolute left-4 top-4 max-w-[70%] rounded-md bg-neutral-900/80 px-3 py-1 text-xs font-semibold text-white">{captions[index]}</p>
          )}
          <CloseButton onClick={onClose} />

          {count > 1 && (
            <>
              <StepButton
                side="left"
                label="Previous photo"
                onClick={() => onIndexChange((index - 1 + count) % count)}
              />
              <StepButton side="right" label="Next photo" onClick={() => onIndexChange((index + 1) % count)} />
              <p className="text-tabular absolute bottom-4 left-1/2 -translate-x-1/2 rounded-sm bg-neutral-900/80 px-3 py-1 text-xs font-semibold text-white">
                {index + 1} / {count}
              </p>
            </>
          )}
        </div>
      )}
    </Dialog>
  );
}

function StepButton({ side, label, onClick }: { side: 'left' | 'right'; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={`interactive touch-hit absolute top-1/2 -translate-y-1/2 rounded-full bg-[var(--color-white)]/90 p-2 text-charcoal hover:bg-[var(--color-white)] ${
        side === 'left' ? 'left-3' : 'right-3'
      }`}
    >
      <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden>
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d={side === 'left' ? 'M15.75 19.5L8.25 12l7.5-7.5' : 'M8.25 4.5l7.5 7.5-7.5 7.5'}
        />
      </svg>
    </button>
  );
}

function CloseButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Close photo viewer"
      className="interactive touch-hit absolute right-3 top-3 rounded-full bg-[var(--color-white)]/90 p-2 text-charcoal hover:bg-[var(--color-white)]"
    >
      <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
      </svg>
    </button>
  );
}
