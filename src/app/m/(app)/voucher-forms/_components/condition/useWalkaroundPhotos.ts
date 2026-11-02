'use client';

// The walk-around set (damage billing, spec 2026-10-26 §4): one live-camera
// shot per angle, uploaded at once through the shared photo path (category
// `vehicle-condition`, kind WALKAROUND + angle) and parked in the offline
// queue when it cannot go now. Each angle has ONE deterministic clientPhotoId
// (walkaroundPhotoId), which is also its queue id: a retake drops the queued
// shot and sends the new one under the same id, and the server replaces the
// stored image — so an offline replay is idempotent. Shots still queued when
// the page reopens arrive as `queued` (read by useVoucherConditions).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getMobileToken } from '@/lib/mobile/client';
import { uploadOrQueuePhotosDetailed } from '@/lib/mobile/photoUpload';
import { discardQueued, type QueuedItem } from '@/lib/offline/queue';
import { isWalkaroundAngle, WALKAROUND_ANGLES, walkaroundPhotoId, type WalkaroundAngle } from '@/lib/damageBilling/walkaround';
import { CONDITION_PHOTO_CATEGORY, type MarkPhotoState } from './useMarkPhotos';

export interface WalkaroundShot {
  angle: WalkaroundAngle;
  clientPhotoId: string;
  /** Object URL of the local blob, the server URL, or '' (still on the phone from an earlier visit). */
  previewUrl: string;
  state: MarkPhotoState;
}

export type WalkaroundShots = Readonly<Partial<Record<WalkaroundAngle, WalkaroundShot>>>;

export interface ServerWalkaroundPhoto {
  id: string;
  kind: string;
  angle?: string | null;
  url: string;
}

/** A walk-around upload found in the offline queue. */
export interface QueuedWalkaroundShot {
  conditionId: string;
  angle: WalkaroundAngle;
  clientPhotoId: string;
  failed: boolean;
}

/** Walk-around uploads still in the queue, from their photo fields. Pure. */
export function queuedWalkaroundShots(items: readonly QueuedItem[]): QueuedWalkaroundShot[] {
  return items.flatMap((item) => {
    const fields = (item.body as { fields?: Record<string, unknown> } | null)?.fields;
    if (fields?.category !== CONDITION_PHOTO_CATEGORY || fields.kind !== 'WALKAROUND') return [];
    const { conditionId, angle } = fields;
    if (typeof conditionId !== 'string' || !isWalkaroundAngle(angle)) return [];
    return [{ conditionId, angle, clientPhotoId: item.id, failed: Boolean(item.failed) }];
  });
}

type Uploader = typeof uploadOrQueuePhotosDetailed;

interface Options {
  conditionId: string;
  initial?: readonly ServerWalkaroundPhoto[];
  queued?: readonly QueuedWalkaroundShot[];
  /** Injected in tests. */
  upload?: Uploader;
  discard?: (id: string) => Promise<void>;
}

/**
 * Server shots, overlaid by queued ones (newer than the server's copy) —
 * except a set-aside upload never hides a shot the server already has.
 */
function startShots(photos: readonly ServerWalkaroundPhoto[], queued: readonly QueuedWalkaroundShot[]): WalkaroundShots {
  const out: Partial<Record<WalkaroundAngle, WalkaroundShot>> = {};
  for (const p of photos) {
    if (p.kind !== 'WALKAROUND' || !isWalkaroundAngle(p.angle)) continue;
    out[p.angle] = { angle: p.angle, clientPhotoId: p.id, previewUrl: p.url, state: 'uploaded' };
  }
  for (const q of queued) {
    if (q.failed && out[q.angle]) continue;
    out[q.angle] = { angle: q.angle, clientPhotoId: q.clientPhotoId, previewUrl: '', state: q.failed ? 'refused' : 'waiting' };
  }
  return out;
}

function stateFrom(result: Awaited<ReturnType<Uploader>>): MarkPhotoState {
  if (result.urls[0]) return 'uploaded';
  return result.queued > 0 ? 'waiting' : 'refused';
}

export function useWalkaroundPhotos({
  conditionId, initial = [], queued = [], upload = uploadOrQueuePhotosDetailed, discard = discardQueued,
}: Options) {
  const [shots, setShots] = useState<WalkaroundShots>(() => startShots(initial, queued));
  const minted = useRef<Map<WalkaroundAngle, string>>(null!);
  if (minted.current === null) minted.current = new Map();
  useEffect(
    () => () => {
      for (const url of minted.current.values()) URL.revokeObjectURL(url);
      minted.current.clear();
    },
    [],
  );

  const setPreview = useCallback((angle: WalkaroundAngle, blob: Blob): string => {
    const old = minted.current.get(angle);
    if (old) URL.revokeObjectURL(old);
    // react-doctor-disable-next-line react-doctor/no-create-object-url-without-revoke -- tracked in `minted`; revoked on retake and on unmount
    const url = URL.createObjectURL(blob);
    minted.current.set(angle, url);
    return url;
  }, []);

  const capture = useCallback(
    async (angle: WalkaroundAngle, file: File) => {
      const clientPhotoId = walkaroundPhotoId(conditionId, angle);
      const previewUrl = setPreview(angle, file);
      setShots((prev) => ({ ...prev, [angle]: { angle, clientPhotoId, previewUrl, state: 'uploading' } }));
      // A retake must not be overtaken by the older shot still parked under the same id.
      await discard(clientPhotoId).catch((err) => console.error('[walk-around] discard failed', err));
      const fields = { category: CONDITION_PHOTO_CATEGORY, conditionId, kind: 'WALKAROUND', angle };
      let state: MarkPhotoState = 'refused';
      try {
        state = stateFrom(await upload([{ file, previewUrl, kind: 'image' }], getMobileToken() ?? '', fields, { clientPhotoIds: [clientPhotoId] }));
      } catch (err) {
        console.error('[walk-around] upload failed', err);
      }
      setShots((prev) => (prev[angle]?.previewUrl === previewUrl ? { ...prev, [angle]: { ...prev[angle]!, state } } : prev));
    },
    [conditionId, discard, setPreview, upload],
  );

  /** Angles with no shot the server has or will get. */
  const missing = useMemo(
    () => WALKAROUND_ANGLES.map((a) => a.code).filter((code) => !shots[code] || shots[code]!.state === 'refused'),
    [shots],
  );

  /** Angles whose shot is still on its way up: not yet complete for the sign gate (the server would 409). */
  const uploading = useMemo(
    () => WALKAROUND_ANGLES.map((a) => a.code).filter((code) => shots[code]?.state === 'uploading'),
    [shots],
  );

  return { shots, missing, uploading, capture };
}
