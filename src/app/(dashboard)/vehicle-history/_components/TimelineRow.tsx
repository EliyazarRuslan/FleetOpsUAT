'use client';

import { useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { TYPE_DOT, TYPE_LABEL } from '../_lib/eventTypes';
import { fmtDateTime } from '@/lib/format/date';
import { usePeopleDirectory } from '@/hooks/usePeopleDirectory';
import { humanizeKey, isRenderablePhoto, photoCaption, visibleMeta } from '../_lib/format';
import type { VehicleFieldChange, VehicleTimelineEvent } from '../_lib/types';
import PhotoLightbox from '@/components/ui/PhotoLightbox';
import { MediaThumb } from '@/components/ui/MediaThumb';

/**
 * One event on the thread. The row is quiet by default — title, who, when —
 * and opens to the full meta grid and its photos only when asked.
 */
export default function TimelineRow({ event, vehicleNumber }: { event: VehicleTimelineEvent; vehicleNumber?: string }) {
  const detailId = useId();
  const [expanded, setExpanded] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const photos = useMemo(() => (event.photos ?? []).filter(isRenderablePhoto), [event.photos]);
  const metaEntries = useMemo(() => visibleMeta(event.meta), [event.meta]);
  const changes = event.changes ?? [];
  const caption = photoCaption(event.at, vehicleNumber);
  const expandable = metaEntries.length > 0 || photos.length > 0 || changes.length > 0;

  return (
    <li className="relative">
      <span
        aria-hidden
        className={cn('absolute -left-[25px] top-3 size-2.5 rounded-full ring-4 ring-surface-raised', TYPE_DOT[event.type])}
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
              <RowSummary event={event} expandable expanded={expanded} />
            </button>
          ) : (
            <div className="min-w-0 flex-1">
              <RowSummary event={event} expandable={false} />
            </div>
          )}

          {event.link && (
            <Link
              href={event.link}
              aria-label={`Open source: ${event.title}`}
              title={`Open ${event.title}`}
              className="interactive inline-flex min-h-11 shrink-0 items-center gap-2 rounded-md px-2 text-xs font-semibold text-neutral-500 hover:text-[var(--color-primary-accessible)]"
            >
              Open source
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
          <div id={detailId} className="mt-3 bg-[var(--color-muted-bg)] p-4">
            {changes.length > 0 && <ChangeList changes={changes} />}
            {metaEntries.length > 0 && (
              <dl className={cn('grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2', changes.length > 0 && 'mt-4')}>
                {metaEntries.map(([key, value]) => (
                  <div key={key} className="min-w-0">
                    <dt className="label-th">{humanizeKey(key)}</dt>
                    <dd className="mt-0.5 break-words text-sm text-ink">{value}</dd>
                  </div>
                ))}
              </dl>
            )}

            {photos.length > 0 && (
              <div className={cn((metaEntries.length > 0 || changes.length > 0) && 'mt-4')}>
                <p className="label-th">Photos ({photos.length})</p>
                <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
                  {photos.map((url, index) => (
                    <figure key={url} className="min-w-0">
                      <button
                        type="button"
                        onClick={() => setLightboxIndex(index)}
                        aria-label={`Enlarge photo ${index + 1} of ${photos.length}${caption ? `, ${caption}` : ''}`}
                        // flat-allow: photo thumbnail keeps its frame
                        className="group block w-full overflow-hidden rounded-lg border border-[var(--color-warm-border)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)] focus-visible:ring-offset-2"
                      >
                        <span className="block aspect-square w-full transition-transform duration-200 group-hover:scale-[1.03]">
                          <MediaThumb url={url} alt={`${event.title} attachment ${index + 1}`} />
                        </span>
                      </button>
                      {caption && <figcaption className="mt-1 truncate text-xs tabular-nums text-neutral-500" title={caption}>{caption}</figcaption>}
                    </figure>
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
        captions={caption ? photos.map(() => caption) : undefined}
      />
    </li>
  );
}

function RowSummary({ event, expandable, expanded = false }: { event: VehicleTimelineEvent; expandable: boolean; expanded?: boolean }) {
  // Edit and replacement events report the actor as an email or CCE code.
  const people = usePeopleDirectory();
  return (
    <>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <p className="min-w-0 text-base font-semibold leading-snug text-ink">{people.text(event.title)}</p>
        {expandable && (
          <span className="shrink-0 text-xs font-medium text-neutral-500">
            {expanded ? 'Hide details' : 'Show details'}
          </span>
        )}
      </div>

      <p className="mt-0.5 text-xs tabular-nums text-neutral-500">
        <time dateTime={event.at}>{fmtDateTime(event.at, '—')}</time> · {[TYPE_LABEL[event.type], event.actor ? people.name(event.actor) : null].filter(Boolean).join(' · ')}
      </p>

      {event.detail && <p className="mt-1 text-sm leading-relaxed text-neutral-600">{people.text(event.detail)}</p>}
    </>
  );
}

/** Edit events: each changed field, the old value struck through, then the new one. */
function ChangeList({ changes }: { changes: readonly VehicleFieldChange[] }) {
  return (
    <div>
      <p className="label-th">Changes</p>
      <ul className="mt-1 space-y-1">
        {changes.map((c) => (
          <li key={c.field} className="flex flex-wrap items-baseline gap-x-2 text-sm">
            <span className="font-medium text-ink">{c.field}</span>
            <span className="text-neutral-500 line-through decoration-neutral-400">{c.from ?? '—'}</span>
            <span aria-hidden className="text-neutral-500">→</span>
            <span className="sr-only">changed to</span>
            <span className="text-ink">{c.to ?? '—'}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
