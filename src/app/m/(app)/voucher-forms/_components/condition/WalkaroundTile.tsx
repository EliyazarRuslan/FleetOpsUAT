'use client';

import { cn } from '@/lib/utils';
import { thumbUrl } from '@/lib/media/thumbUrl';
import type { MarkPhotoState } from './useMarkPhotos';
import type { WalkaroundShot } from './useWalkaroundPhotos';

const STATE_WORD: Readonly<Record<MarkPhotoState, { label: string; className: string } | null>> = {
  uploading: { label: 'Uploading', className: 'bg-[var(--status-info-bg)] text-[var(--status-info-fg)]' },
  waiting: { label: 'On phone', className: 'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]' },
  refused: { label: 'Retake', className: 'bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]' },
  uploaded: null,
};

interface WalkaroundTileProps {
  label: string;
  shot: WalkaroundShot | undefined;
  disabled: boolean;
  onTake: () => void;
}

const CHECK_PATH = 'M4.5 12.75l6 6 9-13.5';

const CAMERA_PATH =
  'M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316zM16.5 12.75a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0z';

function accessibleName(label: string, shot: WalkaroundShot | undefined, disabled: boolean): string {
  if (!shot) return disabled ? `${label}: no photo` : `${label}: take photo`;
  const word = STATE_WORD[shot.state]?.label;
  const status = word ? `photo ${word.toLowerCase()}` : 'photo taken';
  return disabled ? `${label}: ${status}` : `${label}: ${status}, retake`;
}

/**
 * One walk-around angle: an empty camera tile until shot, then the photo
 * (local blob until the server has it) with its sync word. Tapping opens the
 * live camera again — a retake replaces the shot.
 */
export default function WalkaroundTile({ label, shot, disabled, onTake }: WalkaroundTileProps) {
  const word = shot ? STATE_WORD[shot.state] : null;
  return (
    <li className="flex min-w-0 flex-col gap-1">
      <button
        type="button"
        onClick={onTake}
        disabled={disabled}
        aria-label={accessibleName(label, shot, disabled)}
        className={cn(
          'interactive relative aspect-square overflow-hidden rounded-md disabled:cursor-default',
          shot
            ? 'flex items-center justify-center border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] text-neutral-500'
            : 'flex items-center justify-center border-2 border-dashed border-neutral-300 bg-neutral-50 text-neutral-400 enabled:hover:border-[var(--color-primary)] enabled:hover:bg-white',
        )}
      >
        {shot?.previewUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- local blob / stored upload preview
          <img src={thumbUrl(shot.previewUrl, 320)} alt="" className="size-full object-cover" />
        ) : (
          <svg aria-hidden className="size-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d={shot ? CHECK_PATH : CAMERA_PATH} />
          </svg>
        )}
        {word && (
          <span
            className={cn(
              'absolute inset-x-1 bottom-1 truncate rounded-sm px-1 py-0.5 text-center text-3xs font-semibold',
              word.className,
              shot?.state === 'uploading' && 'animate-pulse motion-reduce:animate-none',
            )}
          >
            {word.label}
          </span>
        )}
      </button>
      <span aria-hidden className="line-clamp-2 text-center text-3xs font-semibold leading-tight text-neutral-600">{label}</span>
    </li>
  );
}
