'use client';

import { DISABLED_CONTROL, FOCUS_RING } from '../controlStates';
import { useState, type ReactNode } from 'react';
import { MediaThumb } from '@/components/ui/MediaThumb';
import Spinner from '@/components/ui/spinner';
import { Skeleton } from '@/components/ui/Skeleton';
import PhotoLightbox from '@/components/ui/PhotoLightbox';
import { fmtDateTime } from '@/lib/format/date';
import { attachmentTiles, type AttachmentCaption, type AttachmentTile } from './attachmentTiles';

interface CaseAttachmentsProps {
  urls: readonly string[];
  /** url → caption (visit scope, uploader, time). */
  captions?: Readonly<Record<string, AttachmentCaption>>;
  title?: string;
  /** Names the photos for the lightbox and alt text, e.g. "SNC1234A evidence". */
  label: string;
  /** The URL list itself is still loading — show placeholder tiles. */
  loading?: boolean;
  emptyText?: string;
  /** An upload control or note under the grid. */
  children?: ReactNode;
  /** Adds a remove control to each tile (permission-gated by the caller). */
  onRemove?: (url: string) => void;
  /** URL being removed — its remove control disables and shows a spinner. */
  removingUrl?: string | null;
  /** Hide the heading when the surrounding card already labels the grid. */
  showTitle?: boolean;
  /** Extra content under a tile's caption, e.g. a status badge. */
  renderTileExtra?: (url: string) => ReactNode;
  /** Hide the remove control on tiles that may not be removed. */
  hideRemove?: (url: string) => boolean;
}

interface RemoveProps {
  onRemove?: (url: string) => void;
  removingUrl?: string | null;
  renderTileExtra?: (url: string) => ReactNode;
  hideRemove?: (url: string) => boolean;
}

/** v2 thumb: fills its grid column at 4:3, control radius. */
const TILE = 'relative block aspect-[4/3] w-full overflow-hidden rounded-md border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)]';

function PdfTile({ url, n }: { url: string; n: number }) {
  return (
    <a href={url} target="_blank" rel="noreferrer" className={`dashboard-touch ${TILE} ${FOCUS_RING} not-focus-visible:hover:ring-2 not-focus-visible:hover:ring-[var(--color-primary)]`} aria-label={`Open document ${n} in a new tab`}>
      <span className="flex size-full flex-col items-center justify-center gap-1 text-neutral-500">
        <svg className="size-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5A3.375 3.375 0 0010.125 2.25H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" />
        </svg>
        <span className="text-xs font-semibold">PDF</span>
      </span>
    </a>
  );
}

type ThumbState = 'loading' | 'ready' | 'failed';

/** Thumbnail button with a skeleton until the image (or video frame) arrives. */
function MediaTile({ url, n, total, label, onOpen }: { url: string; n: number; total: number; label: string; onOpen: () => void }) {
  const [state, setState] = useState<ThumbState>('loading');
  const ready = () => setState('ready');
  return (
    <button type="button" onClick={onOpen} aria-label={`Enlarge photo ${n} of ${total}`} className={`dashboard-touch ${TILE} ${FOCUS_RING} not-focus-visible:hover:ring-2 not-focus-visible:hover:ring-[var(--color-primary)]`}>
      {state === 'loading' && <Skeleton className="absolute inset-0 rounded-none" />}
      {state === 'failed' && <span className="absolute inset-0 flex items-center justify-center p-1 text-center text-xs text-neutral-500">Preview unavailable</span>}
      <span
        className={`block size-full ${state === 'ready' ? '' : 'opacity-0'}`}
        onLoad={ready}
        onLoadedData={ready}
        onLoadedMetadata={ready}
        onError={() => setState('failed')}
      >
        <MediaThumb url={url} alt={`${label} — attachment ${n} of ${total}`} />
      </span>
    </button>
  );
}

function Caption({ caption }: { caption?: AttachmentCaption }) {
  if (!caption) return null;
  return (
    <>
      {caption.scope && <p className="mt-0.5 truncate text-xs font-medium text-neutral-600" title={caption.scope}>{caption.scope}</p>}
      {caption.by && <p className="truncate text-xs text-neutral-500" title={`Uploaded by ${caption.by}`}>By {caption.by}</p>}
      {caption.at && <p className="truncate text-xs tabular-nums text-neutral-500" title={fmtDateTime(caption.at)}>{fmtDateTime(caption.at)}</p>}
    </>
  );
}

/** Remove control inside the tile's top-right corner: 24px disc with a 32px hit area, extended to 44px on touch. */
function RemoveButton({ url, n, removing, onRemove }: { url: string; n: number; removing: boolean; onRemove: (url: string) => void }) {
  return (
    <button
      type="button"
      onClick={() => onRemove(url)}
      disabled={removing}
      aria-label={`Remove attachment ${n}`}
      title="Remove attachment"
      className={`interactive touch-hit absolute right-1 top-1 z-10 flex size-6 after:-translate-x-1.5 after:translate-y-1.5 items-center justify-center rounded-full bg-inverse/85 text-on-inverse shadow before:absolute before:-inset-1 before:content-[''] hover:bg-[var(--color-danger)] ${DISABLED_CONTROL} ${FOCUS_RING}`}
    >
      {removing ? <Spinner size="sm" className="border-current border-t-transparent" /> : (
        <svg className="size-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
        </svg>
      )}
    </button>
  );
}

function Tile({ tile, n, total, label, onOpen, onRemove, removingUrl, renderTileExtra, hideRemove }: { tile: AttachmentTile; n: number; total: number; label: string; onOpen: (i: number) => void } & RemoveProps) {
  const { mediaIndex } = tile;
  const removing = removingUrl === tile.url;
  const removable = onRemove && !hideRemove?.(tile.url);
  return (
    <li className="relative min-w-0" aria-busy={removing}>
      {removable && <RemoveButton url={tile.url} n={n} removing={removing} onRemove={onRemove} />}
      {mediaIndex === null ? (
        <PdfTile url={tile.url} n={n} />
      ) : (
        <MediaTile url={tile.url} n={mediaIndex + 1} total={total} label={label} onOpen={() => onOpen(mediaIndex)} />
      )}
      <Caption caption={tile.caption} />
      {renderTileExtra?.(tile.url)}
    </li>
  );
}

function LoadingTiles() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading attachments" className="grid grid-cols-3 gap-2 sm:grid-cols-4">
      {['a', 'b', 'c'].map((k) => <Skeleton key={k} className="aspect-[4/3] w-full rounded-md" />)}
    </div>
  );
}

/**
 * Attachments panel for any case type: photo / video / PDF tiles with
 * skeleton placeholders while each thumbnail loads, captions, and the shared
 * photo lightbox (arrow keys step). PDFs open in a new tab. Unsafe URLs are
 * dropped (only /uploads and /api/uploads render).
 */
export default function CaseAttachments({ urls, captions, title = 'Attachments', label, loading = false, emptyText = 'No attachments yet.', children, onRemove, removingUrl, showTitle = true, renderTileExtra, hideRemove }: CaseAttachmentsProps) {
  const [open, setOpen] = useState<number | null>(null);
  const { tiles, media } = attachmentTiles(urls, captions);
  const heading = tiles.length > 0 ? `${title} · ${tiles.length}` : title;
  return (
    <section aria-label={title}>
      {showTitle && <h3 className="section-title mb-2">{heading}</h3>}
      {loading && tiles.length === 0 && <LoadingTiles />}
      {!loading && tiles.length === 0 && <p className="text-xs text-neutral-500">{emptyText}</p>}
      {tiles.length > 0 && (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {tiles.map((t, i) => <Tile key={t.url} tile={t} n={i + 1} total={media.length} label={label} onOpen={setOpen} onRemove={onRemove} removingUrl={removingUrl} renderTileExtra={renderTileExtra} hideRemove={hideRemove} />)}
        </ul>
      )}
      {children && <div className="mt-3">{children}</div>}
      <PhotoLightbox photos={media} index={open} onIndexChange={setOpen} onClose={() => setOpen(null)} label={label} />
    </section>
  );
}
