'use client';

// Photos attached to condition marks. Each pick uploads at once through the
// shared photo path (category `vehicle-condition`, tags conditionId / markId /
// kind MARK, a minted clientPhotoId) and falls back to the offline queue, so
// the mark keeps a local thumbnail from the blob while it waits.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { genId, getMobileToken } from '@/lib/mobile/client';
import { uploadOrQueuePhotosDetailed, type PickedPhoto } from '@/lib/mobile/photoUpload';
import { discardQueued } from '@/lib/offline/queue';

export type MarkPhotoState = 'uploading' | 'waiting' | 'uploaded' | 'refused';

export interface MarkPhoto {
  clientPhotoId: string;
  markId: string;
  /** Object URL of the local blob, or the server URL for photos loaded from the server. */
  previewUrl: string;
  state: MarkPhotoState;
  url?: string;
}

export const CONDITION_PHOTO_CATEGORY = 'vehicle-condition';

type Uploader = typeof uploadOrQueuePhotosDetailed;

interface Options {
  conditionId: string;
  initial?: readonly MarkPhoto[];
  /** Injected in tests. */
  upload?: Uploader;
  discard?: (id: string) => Promise<void>;
}

function stateFrom(result: Awaited<ReturnType<Uploader>>): Pick<MarkPhoto, 'state' | 'url'> {
  if (result.urls[0]) return { state: 'uploaded', url: result.urls[0] };
  if (result.queued > 0) return { state: 'waiting' };
  return { state: 'refused' };
}

export function useMarkPhotos({ conditionId, initial = [], upload = uploadOrQueuePhotosDetailed, discard = discardQueued }: Options) {
  const [photos, setPhotos] = useState<readonly MarkPhoto[]>(initial);
  // Object URLs minted here — revoked on removal and on unmount.
  const minted = useRef<Set<string>>(null!);
  if (minted.current === null) minted.current = new Set();
  useEffect(
    () => () => {
      for (const url of minted.current) URL.revokeObjectURL(url);
      minted.current.clear();
    },
    [],
  );

  const patch = useCallback((id: string, next: Partial<MarkPhoto>) => {
    setPhotos((list) => list.map((p) => (p.clientPhotoId === id ? { ...p, ...next } : p)));
  }, []);

  const add = useCallback(
    async (markId: string, picked: readonly PickedPhoto[]) => {
      const fresh = picked.map((p) => {
        // react-doctor-disable-next-line react-doctor/no-create-object-url-without-revoke -- tracked in `minted`; revoked on remove() and on unmount
        const previewUrl = URL.createObjectURL(p.file);
        minted.current.add(previewUrl);
        return { photo: p, entry: { clientPhotoId: genId(), markId, previewUrl, state: 'uploading' as const } };
      });
      setPhotos((list) => [...list, ...fresh.map((f) => f.entry)]);
      const token = getMobileToken() ?? '';
      await Promise.all(
        fresh.map(async ({ photo, entry }) => {
          const fields = { category: CONDITION_PHOTO_CATEGORY, conditionId, markId, kind: 'MARK' };
          try {
            const result = await upload([photo], token, fields, { clientPhotoIds: [entry.clientPhotoId] });
            patch(entry.clientPhotoId, stateFrom(result));
          } catch (err) {
            console.error('[condition photos] upload failed', err);
            patch(entry.clientPhotoId, { state: 'refused' });
          }
        }),
      );
    },
    [conditionId, patch, upload],
  );

  /**
   * Waiting photos are dropped from the phone's queue (never sent). An
   * uploaded photo is only unlinked here — the server keeps the file.
   */
  const remove = useCallback(
    (clientPhotoId: string) => {
      const target = photos.find((p) => p.clientPhotoId === clientPhotoId);
      if (!target) return;
      if (target.state === 'waiting' || target.state === 'refused') {
        discard(clientPhotoId).catch((err) => console.error('[condition photos] discard failed', err));
      }
      if (minted.current.delete(target.previewUrl)) URL.revokeObjectURL(target.previewUrl);
      setPhotos((list) => list.filter((p) => p.clientPhotoId !== clientPhotoId));
    },
    [discard, photos],
  );

  /** Marks that hold at least one photo the server has or will get. */
  const photoMarkIds = useMemo(
    () => new Set(photos.filter((p) => p.state !== 'refused').map((p) => p.markId)),
    [photos],
  );
  const forMark = useCallback((markId: string) => photos.filter((p) => p.markId === markId), [photos]);

  return { photos, photoMarkIds, forMark, add, remove };
}
