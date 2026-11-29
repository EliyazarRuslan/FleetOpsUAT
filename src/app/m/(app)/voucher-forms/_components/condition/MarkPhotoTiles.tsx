'use client';

import { cn } from '@/lib/utils';
import { thumbUrl } from '@/lib/media/thumbUrl';
import type { MarkPhoto, MarkPhotoState } from './useMarkPhotos';

const STATE_WORD: Readonly<Record<MarkPhotoState, { label: string; className: string } | null>> = {
  uploading: { label: 'Uploading', className: 'bg-[var(--status-info-bg)] text-[var(--status-info-fg)]' },
  waiting: { label: 'Waiting to upload', className: 'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]' },
  refused: { label: 'Needs retry', className: 'bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]' },
  uploaded: null,
};

interface MarkPhotoTilesProps {
  photos: readonly MarkPhoto[];
  markNumber: number;
  disabled?: boolean;
  onRemove: (clientPhotoId: string) => void;
}

/**
 * The mark's photos as square tiles inside the picker grid. The local blob is
 * the thumbnail until the server has it; the state word sits on the tile so a
 * queued photo is never mistaken for a sent one.
 */
export default function MarkPhotoTiles({ photos, markNumber, disabled, onRemove }: MarkPhotoTilesProps) {
  return (
    <>
      {photos.map((p, i) => {
        const word = STATE_WORD[p.state];
        return (
          <div key={p.clientPhotoId} className="relative aspect-square overflow-hidden rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)]">
            {/* eslint-disable-next-line @next/next/no-img-element -- local blob / stored upload preview */}
            <img src={thumbUrl(p.previewUrl, 320)} alt={`Damage at mark ${markNumber}, ${i + 1} of ${photos.length}`} className="size-full object-cover" />
            {word && (
              <span
                className={cn(
                  'absolute inset-x-1 bottom-1 truncate rounded-sm px-1.5 py-0.5 text-center text-3xs font-semibold',
                  word.className,
                  p.state === 'uploading' && 'animate-pulse motion-reduce:animate-none',
                )}
              >
                {word.label}
              </span>
            )}
            <button
              type="button"
              onClick={() => onRemove(p.clientPhotoId)}
              disabled={disabled}
              aria-label={`Remove photo ${i + 1} from mark ${markNumber}`}
              className="absolute right-0 top-0 flex size-11 items-center justify-center text-white disabled:opacity-50"
            >
              <span className="flex size-7 items-center justify-center rounded-full bg-[var(--color-charcoal)]/70">
                <svg aria-hidden className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </span>
            </button>
          </div>
        );
      })}
    </>
  );
}
