'use client';

import { useState } from 'react';
import type { VendorJobPhoto } from '../../../_lib/types';
import styles from '../../../_components/vendorShell.module.css';
import { photoAlt } from '../_lib/photoAlt';
import PhotoDialog from './PhotoDialog';

const THUMB = 160;

/**
 * CCR photos. Plain <img>, not next/image: the URLs are the vendor photo proxy
 * (`/api/vendor/jobs/<id>/photos/<n>`), authorised by the httpOnly vendor
 * cookie. The image optimizer fetches server-side without that cookie, so it
 * would get a 401; the proxy already serves sized, cache-safe responses.
 */
export default function PhotoStrip({ photos }: { photos: VendorJobPhoto[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const count = photos.length;
  return (
    <section aria-labelledby="photos-heading" className={`${styles.ledgerSheet} px-5 pb-5 pt-6`}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="photos-heading" className="font-display text-xl font-medium text-charcoal">Photos</h2>
        <p className="font-mono text-mobile-label tabular-nums text-neutral-600">{count}</p>
      </div>
      {count === 0 ? (
        <p className="mt-3 text-mobile-support text-neutral-600">No photos were taken for this job.</p>
      ) : (
        <ul className="-mx-5 mt-4 flex snap-x gap-3 overflow-x-auto px-5 pb-2">
          {photos.map((p, i) => (
            <li key={p.index} className="shrink-0 snap-start">
              <button
                type="button"
                onClick={() => setOpen(i)}
                aria-label={`Open photo ${i + 1} of ${count}`}
                className="block overflow-hidden rounded-md border border-warm-border bg-cream transition-[border-color,transform] duration-150 hover:border-charcoal active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- cookie-authorised vendor photo proxy; the image optimizer cannot forward the vendor session (see component doc) */}
                <img
                  src={p.url}
                  alt={photoAlt(i, count)}
                  width={THUMB}
                  height={THUMB}
                  loading="lazy"
                  decoding="async"
                  className="size-28 object-cover sm:size-40"
                />
              </button>
            </li>
          ))}
        </ul>
      )}
      <PhotoDialog photos={photos} index={open} onIndexChange={setOpen} onClose={() => setOpen(null)} />
    </section>
  );
}
