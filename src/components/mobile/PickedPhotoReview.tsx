'use client';

import Image from '@/components/security/CspImage';
import Dialog from '@/components/ui/Dialog';
import EvidenceWord from '@/components/mobile/kit/EvidenceWord';
import { EVIDENCE_STATUS } from '@/lib/mobile/statusLanguage';
import type { PickedPhoto } from '@/lib/mobile/photoUpload';

interface PickedPhotoReviewProps {
  photos: readonly PickedPhoto[];
  /** Index of the photo under review, or null when closed. */
  index: number | null;
  label: string;
  /** The form is sending — review only, no Retake / Remove. */
  disabled?: boolean;
  onClose: () => void;
  onRemove: (index: number) => void;
  /** Remove this one and open the capture sheet for a replacement. */
  onRetake: (index: number) => void;
}

const BIG_BUTTON = 'interactive flex min-h-12 flex-1 items-center justify-center rounded-full px-4 text-mobile-support font-semibold';

/**
 * Full-size review of one picked (not yet sent) photo with large Retake /
 * Remove / Keep controls. Nothing here uploads — the parent form still sends
 * its picks on save / submit exactly as before.
 */
export default function PickedPhotoReview({ photos, index, label, disabled, onClose, onRemove, onRetake }: PickedPhotoReviewProps) {
  const photo = index === null ? null : photos[index] ?? null;
  const position = (index ?? 0) + 1;
  const kind = photo?.kind === 'video' ? 'video' : 'photo';
  return (
    <Dialog isOpen={photo !== null} onClose={onClose} variant="sheet-bottom" size="sm" ariaLabel={`Review ${label} ${kind} ${position}`}>
      {photo && (
        <div className="flex flex-col gap-3 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="flex items-center justify-between gap-2 px-1">
            <span className="text-mobile-support font-semibold text-charcoal">
              {label} · {kind} {position}
            </span>
            <EvidenceWord word={EVIDENCE_STATUS['on-phone']} />
          </div>
          <div className="overflow-hidden rounded-xl bg-black">
            {photo.kind === 'video' ? (
              <video src={photo.previewUrl} className="max-h-[60vh] w-full object-contain" controls playsInline preload="metadata" aria-label={`${label} video ${position}`} />
            ) : (
              // Blob preview — `unoptimized` skips the image loader (same as PhotoCapture).
              <div className="relative h-[60vh] w-full">
                <Image src={photo.previewUrl} alt={`${label} ${position}`} fill unoptimized sizes="100vw" className="object-contain" />
              </div>
            )}
          </div>
          <div className="flex gap-2">
            {!disabled && (
              <>
                <button type="button" onClick={() => onRetake(position - 1)} className={`${BIG_BUTTON} bg-charcoal text-white`}>
                  Retake
                </button>
                <button type="button" onClick={() => onRemove(position - 1)} className={`${BIG_BUTTON} border border-[var(--color-warm-border)] text-[var(--color-danger)]`}>
                  Remove
                </button>
              </>
            )}
            <button type="button" onClick={onClose} className={`${BIG_BUTTON} border border-[var(--color-warm-border)] text-charcoal`}>
              Keep
            </button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
