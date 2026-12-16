'use client';

import { MediaThumb } from '@/components/ui/MediaThumb';
import { fmtSgDateTime } from '@/lib/sgTime';
import type { SlotFile } from './attachmentModel';

interface AttachmentFileTileProps {
  file: SlotFile;
  slotLabel: string;
  /** Opens the lightbox on this image. */
  onEnlarge?: () => void;
  /** Present when the file may be removed here (case-level files, with permission). */
  onRemove?: () => void;
  removing?: boolean;
}

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)] focus-visible:ring-offset-2';
const THUMB = `interactive block size-20 shrink-0 overflow-hidden rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] ${FOCUS}`;

function DocIcon() {
  return (
    <svg className="size-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5A3.375 3.375 0 0010.125 2.25H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" />
    </svg>
  );
}

function Preview({ file, slotLabel, onEnlarge }: Pick<AttachmentFileTileProps, 'file' | 'slotLabel' | 'onEnlarge'>) {
  const { view } = file;
  if (view.kind === 'image') {
    return (
      <button type="button" onClick={onEnlarge} className={THUMB} aria-label={`Enlarge ${view.name}`}>
        <MediaThumb url={view.href} alt={`${slotLabel}: ${view.name}`} />
      </button>
    );
  }
  if (view.kind === 'missing' || view.kind === 'restricted') {
    const text = view.kind === 'restricted' ? 'NRIC access only' : 'Not available';
    return <span className={`${THUMB} flex items-center justify-center p-1 text-center text-xs text-neutral-500`}>{text}</span>;
  }
  const label = view.kind === 'link' ? 'Video' : 'Open';
  const audited = view.kind === 'nric' ? ' (shows an NRIC, recorded in History)' : '';
  return (
    <a href={view.href} target="_blank" rel="noopener noreferrer" className={`${THUMB} flex flex-col items-center justify-center gap-1 text-neutral-600`} aria-label={`Open ${view.name} in a new tab${audited}`}>
      <DocIcon />
      <span className="text-xs font-semibold">{label}</span>
    </a>
  );
}

/** One checklist file: preview, name, where it came from, optional remove. */
export default function AttachmentFileTile({ file, slotLabel, onEnlarge, onRemove, removing = false }: AttachmentFileTileProps) {
  const { view, attachment, fromStatement } = file;
  return (
    // polish-allow:disabled-fade Removal dims the attachment tile.
    <li className={`flex w-full items-start gap-3 sm:w-[calc(50%-0.375rem)] ${removing ? 'opacity-50' : ''}`}>
      <Preview file={file} slotLabel={slotLabel} onEnlarge={onEnlarge} />
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="truncate text-sm font-medium text-ink" title={view.name}>{view.name}</p>
        <p className="text-xs tabular-nums text-neutral-500">{fmtSgDateTime(attachment.createdAt)}</p>
        <p className="text-xs text-neutral-500">{fromStatement ? 'From a statement' : 'Added to the case'}</p>
        {onRemove && (
          <button type="button" onClick={onRemove} disabled={removing} className={`interactive rounded text-xs font-medium text-[var(--status-danger-fg)] underline-offset-2 hover:underline disabled:cursor-default ${FOCUS}`} aria-label={`Remove ${view.name}`}>
            Remove
          </button>
        )}
      </div>
    </li>
  );
}
