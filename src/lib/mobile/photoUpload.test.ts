/** @vitest-environment jsdom */
// src/lib/mobile/photoUpload.test.ts
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/offline/queue', () => ({
  enqueue: vi.fn().mockResolvedValue(undefined),
}));

import { enqueue } from '@/lib/offline/queue';
import { uploadOrQueuePhotos, uploadOrQueuePhotosDetailed, type PickedPhoto } from './photoUpload';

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

  it('logs and drops the photo (without queueing) when the server rejects the upload over HTTP', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 413 }));
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const photos = [makePhoto()];

    const urls = await uploadOrQueuePhotos(photos, 'token-1');

    expect(urls).toEqual([]);
    expect(enqueueMock).not.toHaveBeenCalled();
    expect(consoleErrorSpy).toHaveBeenCalledOnce();
  });

  it('detailed: 413 keeps the photo in `rejected`, 503 queues it, 200 returns its url', async () => {
    const photos = [makePhoto('a.jpg'), makePhoto('b.jpg'), makePhoto('c.jpg')];
    let call = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
      call += 1;
      if (call === 1) return Promise.resolve(new Response('', { status: 413 }));
      if (call === 2) return Promise.resolve(new Response('', { status: 503 }));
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
    expect(enqueueMock).toHaveBeenCalledOnce();
  });

  it('uploadOrQueuePhotos keeps its string[] contract', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: '/uploads/x.jpg' }), { status: 200 }),
    );

    expect(await uploadOrQueuePhotos([makePhoto('x.jpg')], 'tok')).toEqual(['/uploads/x.jpg']);
  });
});
