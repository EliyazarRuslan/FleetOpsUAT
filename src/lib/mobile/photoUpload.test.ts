/** @vitest-environment jsdom */
// src/lib/mobile/photoUpload.test.ts
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/offline/queue', () => ({
  enqueue: vi.fn().mockResolvedValue(undefined),
  // Mirrors the real implementation (see queue.ts) rather than a stub, so
  // these tests exercise the actual shared classification, not a guess at it.
  isPermanentRejection: (status: number) => status >= 400 && status < 500 && status !== 408 && status !== 429,
}));

import { enqueue } from '@/lib/offline/queue';
import {
  rejectedPhotoMessage,
  uploadOrQueuePhotos,
  uploadOrQueuePhotosDetailed,
  type PickedPhoto,
} from './photoUpload';

const enqueueMock = vi.mocked(enqueue);

function setOnline(value: boolean) {
  Object.defineProperty(navigator, 'onLine', { value, configurable: true });
}

function makePhoto(name = 'p.jpg'): PickedPhoto {
  return {
    file: new File([new Uint8Array(4)], name, { type: 'image/jpeg' }),
    previewUrl: `blob:${name}`,
    kind: 'image',
  };
}

/** Reads the uploaded file's name back out of a mocked fetch call's multipart body. */
function uploadedFileName(init: RequestInit | undefined): string {
  const form = init?.body as FormData;
  return (form.get('photo') as File).name;
}

beforeEach(() => {
  enqueueMock.mockClear();
  setOnline(true);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('uploadOrQueuePhotos', () => {
  it('queues all photos without touching the network when the browser reports offline', async () => {
    setOnline(false);
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    const photos = [makePhoto('a.jpg'), makePhoto('b.jpg')];

    const urls = await uploadOrQueuePhotos(photos, 'token-1');

    expect(urls).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(enqueueMock).toHaveBeenCalledTimes(2);
  });

  it('R1 parity: offline, a photo that fails to enqueue is reported as rejected (status 0), not counted as queued', async () => {
    setOnline(false);
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    enqueueMock.mockRejectedValueOnce(new Error('QuotaExceededError'));
    const photos = [makePhoto('a.jpg'), makePhoto('b.jpg'), makePhoto('c.jpg')];

    const result = await uploadOrQueuePhotosDetailed(photos, 'token-1');

    expect(result.queued).toBe(2);
    expect(result.rejected).toMatchObject([{ status: 0 }]);
    expect(consoleErrorSpy).toHaveBeenCalled();
  });

  it('queues all photos without touching the network when there is no session token', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    const photos = [makePhoto()];

    const urls = await uploadOrQueuePhotos(photos, '');

    expect(urls).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(enqueueMock).toHaveBeenCalledTimes(1);
  });

  it('queues a photo when fetch rejects with a network TypeError', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    const photos = [makePhoto()];

    const urls = await uploadOrQueuePhotos(photos, 'token-1');

    expect(urls).toEqual([]);
    expect(enqueueMock).toHaveBeenCalledTimes(1);
  });

  it('queues a photo when fetch rejects with our own TimeoutError', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new DOMException('timed out', 'TimeoutError'));
    const photos = [makePhoto()];

    const urls = await uploadOrQueuePhotos(photos, 'token-1');

    expect(urls).toEqual([]);
    expect(enqueueMock).toHaveBeenCalledTimes(1);
  });

  it('returns the uploaded URL and does not queue on a successful response', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: '/uploads/x.jpg' }), { status: 200 }),
    );
    const photos = [makePhoto()];

    const urls = await uploadOrQueuePhotos(photos, 'token-1');

    expect(urls).toEqual(['/uploads/x.jpg']);
    expect(enqueueMock).not.toHaveBeenCalled();
  });

  it('passes an AbortSignal to fetch so the request cannot hang forever', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ success: true, data: '/uploads/x.jpg' }), { status: 200 }));
    const photos = [makePhoto()];

    await uploadOrQueuePhotos(photos, 'token-1');

    expect(fetchMock).toHaveBeenCalledOnce();
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('enqueues the photo PRE-FAILED (not dropped) when the server rejects the upload over HTTP', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 413 }));
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const photos = [makePhoto()];

    const urls = await uploadOrQueuePhotos(photos, 'token-1');

    expect(urls).toEqual([]);
    expect(enqueueMock).toHaveBeenCalledOnce();
    expect(enqueueMock.mock.calls[0][0]).toMatchObject({ failed: true, lastStatus: 413 });
    // A pre-failed item is never auto-replayed (flushQueue skips `failed:
    // true`) — no point asking the worker to wake up and try it.
    expect(enqueueMock.mock.calls[0][1]).toEqual({ requestSync: false });
    expect(consoleErrorSpy).toHaveBeenCalledOnce();
  });

  it('detailed: 413 is refused (pre-failed), 503 is queued (transient), 200 returns its url', async () => {
    const photos = [makePhoto('a.jpg'), makePhoto('b.jpg'), makePhoto('c.jpg')];
    vi.spyOn(globalThis, 'fetch').mockImplementation((_url, init) => {
      const name = uploadedFileName(init as RequestInit);
      if (name === 'a.jpg') return Promise.resolve(new Response('', { status: 413 }));
      if (name === 'b.jpg') return Promise.resolve(new Response('', { status: 503 }));
      return Promise.resolve(
        new Response(JSON.stringify({ success: true, data: '/uploads/c.jpg' }), { status: 200 }),
      );
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    const result = await uploadOrQueuePhotosDetailed(photos, 'tok');

    expect(result.urls).toEqual(['/uploads/c.jpg']);
    expect(result.queued).toBe(1);
    expect(result.rejected).toHaveLength(1);
    expect(result.rejected[0]).toMatchObject({ status: 413 });
    expect(result.rejected[0].photo.file.name).toBe('a.jpg');
    expect(enqueueMock).toHaveBeenCalledTimes(2);

    const preFailedCall = enqueueMock.mock.calls.find(([item]) => item.failed);
    expect(preFailedCall?.[0]).toMatchObject({ failed: true, attempts: 1, retries: 1, lastStatus: 413 });
    const transientCall = enqueueMock.mock.calls.find(([item]) => !item.failed);
    expect(transientCall?.[0]).not.toHaveProperty('failed');
  });

  it('detailed: 415 is refused', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 415 }));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const photos = [makePhoto()];

    const result = await uploadOrQueuePhotosDetailed(photos, 'tok');

    expect(result.rejected).toMatchObject([{ status: 415 }]);
    expect(enqueueMock.mock.calls[0][0]).toMatchObject({ failed: true, lastStatus: 415 });
  });

  it('detailed: 302 is queued as transient, not refused', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 302 }));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const photos = [makePhoto()];

    const result = await uploadOrQueuePhotosDetailed(photos, 'tok');

    expect(result.rejected).toEqual([]);
    expect(result.queued).toBe(1);
    expect(enqueueMock.mock.calls[0][0]).not.toHaveProperty('failed');
  });

  it('detailed: a malformed 200 body is refused with status 200', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('not json', { status: 200 }));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const photos = [makePhoto()];

    const result = await uploadOrQueuePhotosDetailed(photos, 'tok');

    expect(result.rejected).toMatchObject([{ status: 200 }]);
    expect(enqueueMock.mock.calls[0][0]).toMatchObject({ failed: true, lastStatus: 200 });
  });

  it('detailed: an unexpected thrown non-network error is refused with status 0', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('boom'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const photos = [makePhoto()];

    const result = await uploadOrQueuePhotosDetailed(photos, 'tok');

    expect(result.rejected).toMatchObject([{ status: 0 }]);
    expect(enqueueMock.mock.calls[0][0]).toMatchObject({ failed: true, lastStatus: 0 });
  });

  it('R1: a refused photo that fails to enqueue never fails the batch — logged, reported as rejected', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 413 }));
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    enqueueMock.mockRejectedValueOnce(new Error('QuotaExceededError'));
    const photos = [makePhoto('a.jpg')];

    const result = await uploadOrQueuePhotosDetailed(photos, 'tok');

    expect(result.urls).toEqual([]);
    expect(result.queued).toBe(0);
    expect(result.rejected).toMatchObject([{ status: 413 }]);
    expect(consoleErrorSpy).toHaveBeenCalled();
  });

  it('R1: a transient photo that fails to enqueue is reported as rejected (its real status), not silently dropped', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 503 }));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    enqueueMock.mockRejectedValueOnce(new Error('QuotaExceededError'));
    const photos = [makePhoto('a.jpg')];

    const result = await uploadOrQueuePhotosDetailed(photos, 'tok');

    expect(result.queued).toBe(0);
    expect(result.rejected).toMatchObject([{ status: 503 }]);
    expect(consoleErrorSpy).toHaveBeenCalled();
  });

  it('uploadOrQueuePhotos keeps its string[] contract', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: '/uploads/x.jpg' }), { status: 200 }),
    );

    expect(await uploadOrQueuePhotos([makePhoto('x.jpg')], 'tok')).toEqual(['/uploads/x.jpg']);
  });
});

describe('rejectedPhotoMessage', () => {
  it('is empty for no rejections', () => {
    expect(rejectedPhotoMessage([])).toBe('');
  });

  it('uses singular wording and the first item\'s reason for one refused photo', () => {
    const msg = rejectedPhotoMessage([{ photo: makePhoto('a.jpg'), status: 413 }]);
    expect(msg).toContain('1 photo was refused');
    expect(msg).toContain('too large');
    expect(msg).toContain('retry or delete it there');
  });

  it('uses plural wording for multiple refused photos', () => {
    const msg = rejectedPhotoMessage([
      { photo: makePhoto('a.jpg'), status: 413 },
      { photo: makePhoto('b.jpg'), status: 415 },
    ]);
    expect(msg).toContain('2 photos were refused');
    expect(msg).toContain('retry or delete them there');
  });

  it('R4: a client-side error (status 0) does not say "refused by the server"', () => {
    const msg = rejectedPhotoMessage([{ photo: makePhoto('a.jpg'), status: 0 }]);
    expect(msg).not.toContain('refused by the server');
    expect(msg).toContain('could not be uploaded from this phone');
  });

  it('R4: a malformed 2xx does not say "refused by the server"', () => {
    const msg = rejectedPhotoMessage([{ photo: makePhoto('a.jpg'), status: 200 }]);
    expect(msg).not.toContain('refused by the server');
    expect(msg).toContain('unreadable response from the server');
  });
});
