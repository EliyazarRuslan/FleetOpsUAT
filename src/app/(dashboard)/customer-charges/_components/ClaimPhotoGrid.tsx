'use client';

import { useState } from 'react';
import Dialog from '@/components/ui/Dialog';
import { type ClaimPhotoDto, type CustomerClaimDto } from './claimTypes';

/* ------------------------------------------------------------------ *
 * Photo gallery + lightbox. Lightbox selection is fully local to this
 * section, so its state lives here rather than in the parent.
 * ------------------------------------------------------------------ */

export default function ClaimPhotoGrid({ claim }: { claim: CustomerClaimDto }) {
  const [lightbox, setLightbox] = useState<ClaimPhotoDto | null>(null);

  return (
    <>
      <section className="rounded-xl border border-neutral-100 bg-white p-4">
        <h4 className="label-section">Photos ({claim.photos.length})</h4>
        {claim.photos.length === 0 ? (
          <p className="mt-3 text-sm text-neutral-400">No photos attached.</p>
        ) : (
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {claim.photos.map((photo) => (
              <button
                key={photo.id}
                type="button"
                onClick={() => setLightbox(photo)}
                className="group block overflow-hidden rounded-lg border border-neutral-200 transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)] focus-visible:ring-offset-2"
                aria-label={`Enlarge claim photo ${photo.id}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- runtime-uploaded claim photo served by an authenticated API URL; next/image optimization not applicable */}{/* react-doctor-disable-next-line react-doctor/nextjs-no-img-element -- runtime-uploaded claim photo from authenticated API URL; next/image not applicable */}
                <img
                  src={photo.url}
                  alt={`Claim ${claim.claimRef} attachment ${photo.id}`}
                  className="aspect-square w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                  loading="lazy"
                />
              </button>
            ))}
          </div>
        )}
      </section>

      <Dialog
        isOpen={lightbox !== null}
        onClose={() => setLightbox(null)}
        variant="modal"
        size="xl"
        ariaLabel="Enlarged claim photo"
      >
        {lightbox && (
          <div className="flex items-center justify-center bg-neutral-900 p-2">
            {/* eslint-disable-next-line @next/next/no-img-element -- runtime-uploaded claim photo served by an authenticated API URL; next/image optimization not applicable */}{/* react-doctor-disable-next-line react-doctor/nextjs-no-img-element -- runtime-uploaded claim photo from authenticated API URL; next/image not applicable */}
            <img
              src={lightbox.url}
              alt={`Claim ${claim.claimRef} attachment (enlarged)`}
              className="max-h-[80dvh] w-auto max-w-full rounded-lg object-contain"
            />
          </div>
        )}
      </Dialog>
    </>
  );
}
