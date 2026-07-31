'use client';

import { useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { TYPE_DOT, TYPE_LABEL } from '../_lib/eventTypes';
import { formatEventTime, humanizeKey, isRenderablePhoto } from '../_lib/format';
import type { VehicleTimelineEvent } from '../_lib/types';
import PhotoLightbox from './PhotoLightbox';

/**
 * One event on the thread. The row is quiet by default — title, who, when —
 * and opens to the full meta grid and its photos only when asked.
 */
export default function TimelineRow({ event }: { event: VehicleTimelineEvent }) {
  const detailId = useId();
  const [expanded, setExpanded] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const photos = useMemo(() => (event.photos ?? []).filter(isRenderablePhoto), [event.photos]);
  const metaEntries = useMemo(() => Object.entries(event.meta ?? {}).filter(([, value]) => value), [event.meta]);
  const expandable = metaEntries.length > 0 || photos.length > 0;

  return (
    <li className="relative">
      <span
        aria-hidden
        className={cn('absolute -left-[25px] top-3 size-2.5 rounded-full ring-4 ring-white', TYPE_DOT[event.type])}
      />

      <div className="border-b border-[var(--color-warm-border)] py-3 last:border-b-0">
        <div className="flex items-start gap-3">
          {expandable ? (
            <button
              type="button"
              onClick={() => setExpanded((previous) => !previous)}
              aria-expanded={expanded}
              aria-controls={detailId}
              className="interactive min-w-0 flex-1 rounded-md text-left"
            >
              <RowSummary event={event} expandable />
            </button>
          ) : (
            <div className="min-w-0 flex-1">
              <RowSummary event={event} expandable={false} />
            </div>
          )}

          {event.link && (
            <Link
              href={event.link}
              aria-label={`Open ${event.title}`}
              title={`Open ${event.title}`}
              className="interactive mt-0.5 shrink-0 rounded-md p-1 text-neutral-400 hover:text-[var(--color-primary-accessible)]"
            >
              <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75} aria-hidden>
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M13.5 6H5.25A2.25 2.25 0 003 8.25v10.5A2.25 2.25 0 005.25 21h10.5A2.25 2.25 0 0018 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25"
                />
              </svg>
            </Link>
          )}
        </div>

        {expandable && expanded && (
          <div id={detailId} className="mt-3 rounded-xl bg-[var(--color-muted-bg)] p-4">
            {metaEntries.length > 0 && (
              <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
                {metaEntries.map(([key, value]) => (
                  <div key={key} className="min-w-0">
                    <dt className="label-th">{humanizeKey(key)}</dt>
                    <dd className="mt-0.5 break-words text-sm text-charcoal">{value}</dd>
                  </div>
                ))}
              </dl>
            )}

            {photos.length > 0 && (
              <div className={cn(metaEntries.length > 0 && 'mt-4')}>
                <p className="label-th">Photos ({photos.length})</p>
                <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
                  {photos.map((url, index) => (
                    <button
                      key={url}
                      type="button"
                      onClick={() => setLightboxIndex(index)}
                      aria-label={`Enlarge photo ${index + 1} of ${photos.length}`}
                      className="group overflow-hidden rounded-lg border border-[var(--color-warm-border)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)] focus-visible:ring-offset-2"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element -- runtime-uploaded field photo served from /uploads; next/image optimization does not apply */}{/* react-doctor-disable-next-line react-doctor/nextjs-no-img-element -- runtime-uploaded field photo from /uploads; next/image not applicable */}
                      <img
                        src={url}
                        alt={`${event.title} attachment ${index + 1}`}
                        loading="lazy"
                        className="aspect-square w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                      />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <PhotoLightbox
        photos={photos}
        index={lightboxIndex}
        onIndexChange={setLightboxIndex}
        onClose={() => setLightboxIndex(null)}
        label={event.title}
      />
    </li>
  );
}

function RowSummary({ event, expandable }: { event: VehicleTimelineEvent; expandable: boolean }) {
  return (
    <>
      <div className="flex items-baseline gap-2">
        <p className="min-w-0 flex-1 text-sm font-semibold leading-snug text-charcoal">{event.title}</p>
        {expandable && (
          <span className="shrink-0 text-[11px] font-semibold uppercase tracking-[var(--tracking-label)] text-neutral-400">
            Details
          </span>
        )}
      </div>

      <p className="text-tabular mt-0.5 text-xs text-neutral-500">
        {[TYPE_LABEL[event.type], event.actor, formatEventTime(event.at)].filter(Boolean).join(' · ')}
      </p>

      {event.detail && <p className="mt-1 text-sm leading-relaxed text-neutral-600">{event.detail}</p>}
    </>
  );
}
