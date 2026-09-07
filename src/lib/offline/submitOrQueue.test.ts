/** @vitest-environment jsdom */
// src/lib/offline/submitOrQueue.test.ts
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MobileApiError } from '@/lib/mobile/client';

vi.mock('./queue', () => ({ enqueue: vi.fn().mockResolvedValue(undefined) }));

import { enqueue } from './queue';
import { submitOrQueue } from './submitOrQueue';

const enqueueMock = vi.mocked(enqueue);

function setOnline(value: boolean) {
  Object.defineProperty(navigator, 'onLine', { value, configurable: true });
}

const input = {
  id: 'client-123',
  url: '/api/mobile/things',
  body: { hello: 'world' },
  kind: 'thing',
};

beforeEach(() => {
  enqueueMock.mockClear();
  setOnline(true);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('submitOrQueue', () => {
  it('queues without touching the network when the browser reports offline', async () => {
    setOnline(false);
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    const outcome = await submitOrQueue(input);
    expect(outcome).toEqual({ status: 'queued' });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(enqueueMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'client-123', url: '/api/mobile/things', method: 'POST', kind: 'thing', body: input.body }),
    );
  });

  it('returns the unwrapped envelope data on success', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: { id: 'srv-1' } }), { status: 201 }),
    );
    const outcome = await submitOrQueue<{ id: string }>(input);
    expect(outcome).toEqual({ status: 'sent', data: { id: 'srv-1' } });
    expect(enqueueMock).not.toHaveBeenCalled();
  });

  it('queues when fetch throws a network error while "online"', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    const outcome = await submitOrQueue(input);
    expect(outcome).toEqual({ status: 'queued' });
    expect(enqueueMock).toHaveBeenCalledOnce();
  });

  it('queues when the request times out', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new DOMException('timed out', 'TimeoutError'));
    const outcome = await submitOrQueue(input);
    expect(outcome).toEqual({ status: 'queued' });
    expect(enqueueMock).toHaveBeenCalledOnce();
  });

  it('rethrows HTTP errors (e.g. 409 lock) without queueing', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(new Response(JSON.stringify({ success: false, error: 'Already submitted' }), { status: 409 })),
    );
    await expect(submitOrQueue(input)).rejects.toMatchObject({ status: 409 });
    expect(enqueueMock).not.toHaveBeenCalled();
    await expect(submitOrQueue(input)).rejects.toBeInstanceOf(MobileApiError);
  });
});
