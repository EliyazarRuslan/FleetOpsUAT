'use client';

// One optional photo per pre-open "extra item", uploaded at once through the
// shared photo path (category `vehicle-condition`, kind OTHER + angle
// ITEM-<n>, on the bodywork CHECKLIST condition) and parked in the offline
// queue when it cannot go now. Mirrors useWalkaroundPhotos: each item has ONE
// deterministic clientPhotoId (actionItemPhotoId), which is also its queue id,
// so a retake drops the queued shot and an offline replay is idempotent.
//
// Unlike a walk-around angle, the server does NOT replace an OTHER photo it
// already holds (a resend under a known id is a replay that returns the first
// image), so once a shot has reached the server it is final on the phone.
import { useCallback, useEffect, useRef, useState } from 'react';
import { getMobileToken } from '@/lib/mobile/client';
import { uploadOrQueuePhotosDetailed } from '@/lib/mobile/photoUpload';
import { discardQueued } from '@/lib/offline/queue';
import { CONDITION_PHOTO_CATEGORY, type MarkPhotoState } from '../condition/useMarkPhotos';
import type { ServerWalkaroundPhoto } from '../condition/useWalkaroundPhotos';
import { actionItemAngle, actionItemNumber, actionItemPhotoId } from './actionItemPhotoId';

export interface ItemShot {
  clientPhotoId: string;
  /** Object URL of the local blob, or the server URL. */
  previewUrl: string;
  state: MarkPhotoState;
}

export type ItemShots = ReadonlyMap<number, ItemShot>;

type Uploader = typeof uploadOrQueuePhotosDetailed;

interface Options {
  conditionId: string | undefined;
  initial?: readonly ServerWalkaroundPhoto[];
}

/** The bodywork condition's action-item photos (kind OTHER, angle ITEM-<n>). Pure. */
export function startItemShots(photos: readonly ServerWalkaroundPhoto[]): ItemShots {
  const out = new Map<number, ItemShot>();
  for (const p of photos) {
    const n = p.kind === 'OTHER' ? actionItemNumber(p.angle) : null;
    if (n !== null) out.set(n, { clientPhotoId: p.id, previewUrl: p.url, state: 'uploaded' });
  }
  return out;
}

/** A shot the phone may still replace: none yet, still queued, or refused. */
export const canRetake = (shot: ItemShot | undefined): boolean =>
  !shot || shot.state === 'waiting' || shot.state === 'refused';

function stateFrom(result: Awaited<ReturnType<Uploader>>): MarkPhotoState {
  if (result.urls[0]) return 'uploaded';
  return result.queued > 0 ? 'waiting' : 'refused';
}

const withShot = (shots: ItemShots, n: number, shot: ItemShot): ItemShots => new Map(shots).set(n, shot);

export function useActionItemPhotos({ conditionId, initial = [] }: Options) {
  const [shots, setShots] = useState<ItemShots>(() => startItemShots(initial));
  const minted = useRef<Map<number, string>>(null!);
  if (minted.current === null) minted.current = new Map();
  useEffect(
    () => () => {
      for (const url of minted.current.values()) URL.revokeObjectURL(url);
      minted.current.clear();
    },
    [],
  );

  const setPreview = useCallback((n: number, blob: Blob): string => {
    const old = minted.current.get(n);
    if (old) URL.revokeObjectURL(old);
    // react-doctor-disable-next-line react-doctor/no-create-object-url-without-revoke -- tracked in `minted`; revoked on retake and on unmount
    const url = URL.createObjectURL(blob);
    minted.current.set(n, url);
    return url;
  }, []);

  const capture = useCallback(
    async (n: number, file: File) => {
      if (!conditionId) return;
      const clientPhotoId = actionItemPhotoId(conditionId, n);
      const previewUrl = setPreview(n, file);
      setShots((prev) => withShot(prev, n, { clientPhotoId, previewUrl, state: 'uploading' }));
      // A retake must not be overtaken by the older shot still parked under the same id.
      await discardQueued(clientPhotoId).catch((err) => console.error('[preopen] item photo discard failed', err));
      const fields = { category: CONDITION_PHOTO_CATEGORY, conditionId, kind: 'OTHER', angle: actionItemAngle(n) };
      let state: MarkPhotoState = 'refused';
      try {
        state = stateFrom(await uploadOrQueuePhotosDetailed([{ file, previewUrl, kind: 'image' }], getMobileToken() ?? '', fields, { clientPhotoIds: [clientPhotoId] }));
      } catch (err) {
        console.error('[preopen] item photo upload failed', err);
      }
      setShots((prev) => {
        const cur = prev.get(n);
        return cur?.previewUrl === previewUrl ? withShot(prev, n, { ...cur, state }) : prev;
      });
    },
    [conditionId, setPreview],
  );

  return { shots, capture };
}
