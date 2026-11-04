'use client';

import { useId, useRef, useState } from 'react';
import InAppCamera from '@/components/mobile/InAppCamera';
import { canUseInAppCamera } from '@/lib/mobile/camera';
import { normalizeConditionPhoto } from '@/lib/mobile/image';
import { useStableClientId } from '@/lib/offline/useStableClientId';
import { PREOPEN_BODYWORK_SECTION } from '@/lib/preopen/types';
import { PREOPEN_TEMPLATE } from '@/lib/vehicleVouchers/preopenTemplate';
import { voucherFieldValueKey } from '@/lib/vehicleVouchers/registry';
import type { VoucherFormData } from '@/lib/vehicleVouchers/types';
import { cn } from '@/lib/utils';
import { conditionClientIdScope } from '../condition/conditionScope';
import type { MarkPhotoState } from '../condition/useMarkPhotos';
import type { ServerWalkaroundPhoto } from '../condition/useWalkaroundPhotos';
import { usePublishItemUploads } from './itemUploadGate';
import { canRetake, useActionItemPhotos, type ItemShot } from './useActionItemPhotos';

const ITEMS_SECTION = 'action-items';
const ITEM_KEY = /^item(\d+)$/;

interface ActionItemPhotosProps {
  voucherId: string;
  /**
   * The bodywork CHECKLIST condition (server or phone draft). Undefined before
   * either exists: the id the bodywork card minted for it is used instead.
   */
  conditionId: string | undefined;
  data: VoucherFormData;
  /** The bodywork condition's server photos (action-item shots are kind OTHER, angle ITEM-<n>). */
  photos?: readonly ServerWalkaroundPhoto[];
  /** The bodywork section is signed: its condition no longer takes photos. */
  locked: boolean;
  /** Issued voucher. */
  readOnly: boolean;
}

interface Item {
  n: number;
  text: string;
}

/** The non-blank extra items, in template order. Pure. */
function filledItems(data: VoucherFormData): Item[] {
  const fields = PREOPEN_TEMPLATE.sections.find((s) => s.key === ITEMS_SECTION)?.fields ?? [];
  return fields.flatMap((f): Item[] => {
    const n = ITEM_KEY.exec(f.key)?.[1];
    const value = data[voucherFieldValueKey(ITEMS_SECTION, f.key)];
    const text = typeof value === 'string' ? value.trim() : '';
    return n && text ? [{ n: Number(n), text }] : [];
  });
}

const STATE_WORD: Readonly<Record<MarkPhotoState, { label: string; className: string } | null>> = {
  uploading: { label: 'Uploading', className: 'bg-[var(--status-info-bg)] text-[var(--status-info-fg)]' },
  waiting: { label: 'On phone', className: 'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]' },
  refused: { label: 'Retake', className: 'bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]' },
  uploaded: null,
};

const CAMERA_PATH =
  'M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316zM16.5 12.75a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0z';

function accessibleName(n: number, shot: ItemShot | undefined, editable: boolean): string {
  const label = `Item ${n}`;
  if (!shot) return editable ? `${label}: add photo` : `${label}: no photo`;
  const word = STATE_WORD[shot.state]?.label;
  const status = word ? `photo ${word.toLowerCase()}` : 'photo taken';
  return editable && canRetake(shot) ? `${label}: ${status}, retake` : `${label}: ${status}`;
}

/** Why the tiles are disabled, or null when photos can be taken (or the voucher is issued). */
function holdReason({ locked, readOnly }: Pick<ActionItemPhotosProps, 'locked' | 'readOnly'>): string | null {
  return !readOnly && locked ? 'Photos are taken before signing' : null;
}

/** Live-camera capture for one item: the in-app viewfinder when available, else the phone's camera intent. */
function useItemCamera(onCapture: (n: number, file: File) => Promise<void>) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [active, setActive] = useState<number | null>(null);
  const [viewfinder, setViewfinder] = useState(false);
  const [error, setError] = useState('');

  const take = async (n: number, file: File | undefined) => {
    if (!file) return;
    setError('');
    try {
      await onCapture(n, await normalizeConditionPhoto(file));
    } catch (err) {
      console.error('[preopen] could not process the item photo', err);
      setError('That photo could not be processed — take it again.');
    }
  };

  const open = (n: number) => {
    setActive(n);
    if (canUseInAppCamera()) setViewfinder(true);
    else inputRef.current?.click();
  };

  const close = () => {
    setViewfinder(false);
    setActive(null);
  };

  return { inputRef, active, viewfinder, error, take, open, close };
}

interface ItemTileProps {
  item: Item;
  shot: ItemShot | undefined;
  editable: boolean;
  enabled: boolean;
  onTake: () => void;
}

function ItemTile({ item, shot, editable, enabled, onTake }: ItemTileProps) {
  const word = shot ? STATE_WORD[shot.state] : null;
  return (
    <li className="flex min-w-0 items-center gap-3">
      <button
        type="button"
        onClick={onTake}
        disabled={!enabled}
        aria-label={accessibleName(item.n, shot, editable)}
        className={cn(
          'interactive relative flex size-16 shrink-0 flex-col items-center justify-center gap-0.5 overflow-hidden rounded-md disabled:cursor-default',
          shot
            ? 'border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] text-neutral-500'
            : 'border-2 border-dashed border-neutral-300 bg-neutral-50 text-neutral-500 enabled:hover:border-[var(--color-primary)] disabled:opacity-60',
        )}
      >
        {shot?.previewUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- local blob / stored upload preview
          <img src={shot.previewUrl} alt="" className="size-full object-cover" />
        ) : (
          <>
            <svg aria-hidden className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d={CAMERA_PATH} />
            </svg>
            <span className="text-3xs font-semibold leading-tight">{editable ? 'Add photo' : 'No photo'}</span>
          </>
        )}
        {word && (
          <span className={cn('absolute inset-x-1 bottom-1 truncate rounded-sm px-1 py-0.5 text-center text-3xs font-semibold', word.className, shot?.state === 'uploading' && 'animate-pulse motion-reduce:animate-none')}>
            {word.label}
          </span>
        )}
      </button>
      <p className="line-clamp-2 min-w-0 text-mobile-label text-neutral-700">
        <span className="font-semibold">{item.n}.</span> {item.text}
      </p>
    </li>
  );
}

type ItemPhotoListProps = Omit<ActionItemPhotosProps, 'conditionId'> & { conditionId: string; items: Item[] };

function ItemPhotoList({ voucherId, items, conditionId, photos, locked, readOnly }: ItemPhotoListProps) {
  const titleId = useId();
  const { shots, capture } = useActionItemPhotos({ conditionId, initial: photos });
  const { inputRef, active, viewfinder, error, take, open, close } = useItemCamera(capture);
  const reason = holdReason({ locked, readOnly });
  const editable = !readOnly && !locked;
  // A shot mid-upload holds the bodywork sign (the sign would lock the condition under it).
  usePublishItemUploads(voucherId, shots, editable);

  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-3 border-t border-[var(--color-warm-border)] px-4 py-4 pl-5">
      <h4 id={titleId} className="label-section text-neutral-600">Action item photos</h4>
      {editable && <p className="text-mobile-label text-neutral-600">Optional — one photo per item helps the office see what needs doing.</p>}
      {reason && (
        <p role="note" className="rounded-md bg-[var(--color-muted-bg)] px-2 py-1.5 text-mobile-label font-semibold text-neutral-700">
          {reason}
        </p>
      )}
      <ul className="flex flex-col gap-2">
        {items.map((item) => {
          const shot = shots.get(item.n);
          const enabled = editable && canRetake(shot);
          return <ItemTile key={item.n} item={item} shot={shot} editable={editable} enabled={enabled} onTake={() => open(item.n)} />;
        })}
      </ul>
      {error && (
        <p role="alert" className="rounded-md bg-[var(--status-danger-bg)] px-2 py-1.5 text-mobile-label font-semibold text-[var(--status-danger-fg)]">
          {error}
        </p>
      )}
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        capture="environment"
        tabIndex={-1}
        aria-hidden
        className="sr-only"
        onChange={(e) => {
          const input = e.target;
          if (active !== null) void take(active, input.files?.[0]);
          input.value = '';
        }}
      />
      {viewfinder && active !== null && (
        <InAppCamera
          maxShots={1}
          onCancel={close}
          onDone={(files) => {
            close();
            void take(active, files[0]);
          }}
        />
      )}
    </section>
  );
}

/**
 * Pre-open "Action items": an optional photo per filled-in extra item, stored
 * on the bodywork condition (kind OTHER, angle ITEM-<n>) and linked to the
 * derived prep action by that angle. Taken before the bodywork is signed.
 */
export default function ActionItemPhotos(props: ActionItemPhotosProps) {
  // The same id SectionCondition gives a fresh bodywork card, so the tiles work from the first render.
  const mintedId = useStableClientId(conditionClientIdScope(props.voucherId, PREOPEN_BODYWORK_SECTION));
  const items = filledItems(props.data);
  if (items.length === 0) return null;
  const conditionId = props.conditionId ?? mintedId;
  return <ItemPhotoList key={conditionId} {...props} conditionId={conditionId} items={items} />;
}
