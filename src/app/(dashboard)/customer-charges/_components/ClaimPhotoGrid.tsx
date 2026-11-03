'use client';

import { useState } from 'react';
import Modal from '@/components/ui/modal';
import { MediaFull, MediaThumb } from '@/components/ui/MediaThumb';
import { type ClaimPhotoDto, type CustomerClaimDto } from './claimTypes';

/* ------------------------------------------------------------------ *
 * Photo gallery + lightbox. Lightbox selection is fully local to this
 * section, so its state lives here rather than in the parent.
 * ------------------------------------------------------------------ */

export default function ClaimPhotoGrid({ claim }: { claim: CustomerClaimDto }) {
  const [lightbox, setLightbox] = useState<ClaimPhotoDto | null>(null);

  return (
    <>
      <section className="rounded-xl border border-neutral-100 bg-surface-raised p-4">
        <h4 className="label-section">Photos &amp; videos ({claim.photos.length})</h4>
        {claim.photos.length === 0 ? (
          <p className="mt-3 text-sm text-neutral-400">No photos attached.</p>
        ) : (
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {claim.photos.map((photo) => (
              <button
                key={photo.id}
                type="button"
                onClick={() => setLightbox(photo)}
                className="group block overflow-hidden rounded-lg border border-neutral-200 transition-colors hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)] focus-visible:ring-offset-2"
                aria-label={`Enlarge claim photo ${photo.id}`}
              >
                <span className="block aspect-square w-full transition-transform duration-200 group-hover:scale-[1.03]">
                  <MediaThumb url={photo.url} alt={`Claim ${claim.claimRef} attachment ${photo.id}`} />
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      <Modal
        open={lightbox !== null}
        onClose={() => setLightbox(null)}
        size="xl"
        padded={false}
        title={`Claim photo · ${claim.claimRef}`}
      >
        {lightbox && (
          <div className="flex items-center justify-center bg-neutral-900 p-2">
            <MediaFull url={lightbox.url} alt={`Claim ${claim.claimRef} attachment (enlarged)`} />
          </div>
        )}
      </Modal>
    </>
  );
}
