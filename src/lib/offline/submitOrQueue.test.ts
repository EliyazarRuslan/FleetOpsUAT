/** @vitest-environment jsdom */
// src/lib/offline/submitOrQueue.test.ts
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MobileApiError } from '@/lib/mobile/client';

vi.mock('./queue', () => ({
  enqueue: vi.fn().mockResolvedValue(undefined),
  removeQueued: vi.fn().mockResolvedValue(true),
  markInFlight: vi.fn(),
  clearInFlight: vi.fn(),
  claimQueued: vi.fn().mockResolvedValue(null),
  releaseClaim: vi.fn().mockResolvedValue(undefined),
  CLAIM_GRACE_MS: 10_000,
}));

import { enqueue, removeQueued, markInFlight, clearInFlight, claimQueued, releaseClaim } from './queue';
import { submitOrQueue } from './submitOrQueue';

const enqueueMock = vi.mocked(enqueue);
const removeQueuedMock = vi.mocked(removeQueued);
const markInFlightMock = vi.mocked(markInFlight);
const clearInFlightMock = vi.mocked(clearInFlight);
const claimQueuedMock = vi.mocked(claimQueued);
const releaseClaimMock = vi.mocked(releaseClaim);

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
  removeQueuedMock.mockClear();
  removeQueuedMock.mockResolvedValue(true);
  markInFlightMock.mockClear();
  clearInFlightMock.mockClear();
  claimQueuedMock.mockClear();
  claimQueuedMock.mockResolvedValue(null);
  releaseClaimMock.mockClear();
  releaseClaimMock.mockResolvedValue(undefined);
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
    expect(removeQueuedMock).not.toHaveBeenCalled();
  });

  it('queues with the scope carried through, so a later drain can clear the stable client id', async () => {
    setOnline(false);
    const outcome = await submitOrQueue({ ...input, scope: 'breakdown:job-1' });
    expect(outcome).toEqual({ status: 'queued' });
    expect(enqueueMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'client-123', scope: 'breakdown:job-1' }),
    );
  });

  it('queues without a scope field at all when none is given', async () => {
    setOnline(false);
    await submitOrQueue(input);
    const [enqueuedItem] = enqueueMock.mock.calls[0];
    expect(enqueuedItem).not.toHaveProperty('scope');
  });

  it('returns the unwrapped envelope data on success and drops a stale queued twin', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: { id: 'srv-1' } }), { status: 201 }),
    );
    const outcome = await submitOrQueue<{ id: string }>(input);
    expect(outcome).toEqual({ status: 'sent', data: { id: 'srv-1' } });
    expect(enqueueMock).not.toHaveBeenCalled();
    expect(removeQueuedMock).toHaveBeenCalledOnce();
    expect(removeQueuedMock).toHaveBeenCalledWith('client-123', undefined, null);
  });

  it('still resolves as sent and logs when the stale-twin cleanup itself fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: { id: 'srv-1' } }), { status: 201 }),
    );
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    removeQueuedMock.mockRejectedValueOnce(new Error('idb down'));
    const outcome = await submitOrQueue<{ id: string }>(input);
    expect(outcome).toEqual({ status: 'sent', data: { id: 'srv-1' } });
    expect(consoleErrorSpy).toHaveBeenCalledOnce();
  });

  it('queues when fetch throws a network error while "online"', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    const outcome = await submitOrQueue(input);
    expect(outcome).toEqual({ status: 'queued' });
    expect(enqueueMock).toHaveBeenCalledOnce();
    expect(removeQueuedMock).not.toHaveBeenCalled();
  });

  it('queues when the request times out', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new DOMException('timed out', 'TimeoutError'));
    const outcome = await submitOrQueue(input);
    expect(outcome).toEqual({ status: 'queued' });
    expect(enqueueMock).toHaveBeenCalledOnce();
    expect(removeQueuedMock).not.toHaveBeenCalled();
  });

  it('rethrows HTTP errors (e.g. 409 lock) without queueing', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(new Response(JSON.stringify({ success: false, error: 'Already submitted' }), { status: 409 })),
    );
    await expect(submitOrQueue(input)).rejects.toMatchObject({ status: 409 });
    expect(enqueueMock).not.toHaveBeenCalled();
    expect(removeQueuedMock).not.toHaveBeenCalled();
    await expect(submitOrQueue(input)).rejects.toBeInstanceOf(MobileApiError);
  });

  it('rejects without queueing when fetch is aborted by the caller', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new DOMException('aborted', 'AbortError'));
    await expect(submitOrQueue(input)).rejects.toMatchObject({ name: 'AbortError' });
    expect(enqueueMock).not.toHaveBeenCalled();
    expect(removeQueuedMock).not.toHaveBeenCalled();
  });

  it('rejects and logs when enqueue itself fails while offline', async () => {
    setOnline(false);
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    enqueueMock.mockRejectedValueOnce(new Error('idb down'));
    await expect(submitOrQueue(input)).rejects.toThrow('idb down');
    expect(consoleErrorSpy).toHaveBeenCalledOnce();
  });

  it('rethrows a 200 response carrying success:false without queueing', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: false, error: 'nope' }), { status: 200 }),
    );
    await expect(submitOrQueue(input)).rejects.toBeInstanceOf(MobileApiError);
    expect(enqueueMock).not.toHaveBeenCalled();
    expect(removeQueuedMock).not.toHaveBeenCalled();
  });

  it('marks the id in-flight before the live send and clears it after, on success', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: { id: 'srv-1' } }), { status: 201 }),
    );
    await submitOrQueue(input);
    expect(markInFlightMock).toHaveBeenCalledWith('client-123');
    expect(clearInFlightMock).toHaveBeenCalledWith('client-123');
    expect(markInFlightMock.mock.invocationCallOrder[0]).toBeLessThan(
      clearInFlightMock.mock.invocationCallOrder[0],
    );
  });

  it('marks the id in-flight before the live send and clears it after, on a 409', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: false, error: 'Already submitted' }), { status: 409 }),
    );
    await expect(submitOrQueue(input)).rejects.toMatchObject({ status: 409 });
    expect(markInFlightMock).toHaveBeenCalledWith('client-123');
    expect(clearInFlightMock).toHaveBeenCalledWith('client-123');
  });

  it('claims a queued twin before the live send, and releases the claim after, on success', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: { id: 'srv-1' } }), { status: 201 }),
    );
    await submitOrQueue(input);
    expect(claimQueuedMock).toHaveBeenCalledWith('client-123', 45_000 + 10_000, null);
    expect(releaseClaimMock).toHaveBeenCalledWith('client-123', undefined, null);
    expect(claimQueuedMock.mock.invocationCallOrder[0]).toBeLessThan(
      releaseClaimMock.mock.invocationCallOrder[0],
    );
  });

  it('still releases the claim when the live send rejects', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: false, error: 'Already submitted' }), { status: 409 }),
    );
    await expect(submitOrQueue(input)).rejects.toMatchObject({ status: 409 });
    expect(releaseClaimMock).toHaveBeenCalledWith('client-123', undefined, null);
  });

  it('does not claim anything when queueing straight away while offline', async () => {
    setOnline(false);
    await submitOrQueue(input);
    expect(claimQueuedMock).not.toHaveBeenCalled();
    expect(releaseClaimMock).not.toHaveBeenCalled();
  });

  it('tolerates claimQueued and releaseClaim failures without failing the submit', async () => {
    claimQueuedMock.mockRejectedValueOnce(new Error('idb down'));
    releaseClaimMock.mockRejectedValueOnce(new Error('idb down'));
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: { id: 'srv-1' } }), { status: 201 }),
    );
    const outcome = await submitOrQueue<{ id: string }>(input);
    expect(outcome).toEqual({ status: 'sent', data: { id: 'srv-1' } });
  });

  it('returns a conflict outcome (not a throw) on a live 409 when conflictOn409 is set', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: false, error: 'Conflict' }), { status: 409 }),
    );
    const outcome = await submitOrQueue({ ...input, conflictOn409: true });
    expect(outcome).toEqual({ status: 'conflict' });
    expect(enqueueMock).not.toHaveBeenCalled();
  });

  it('a live 409 conflict carries the envelope code and the server message', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: false, error: '2 answers still needed in Open rental: A, B', code: 'STAGE_INCOMPLETE' }), { status: 409 }),
    );
    expect(await submitOrQueue({ ...input, conflictOn409: true })).toEqual({
      status: 'conflict', code: 'STAGE_INCOMPLETE', message: '2 answers still needed in Open rental: A, B',
    });
  });

  it('carries keepPosition onto the queued item only when set', async () => {
    setOnline(false);
    await submitOrQueue({ ...input, keepPosition: true });
    expect(enqueueMock).toHaveBeenCalledWith(expect.objectContaining({ keepPosition: true }));
    enqueueMock.mockClear();
    await submitOrQueue(input);
    expect(enqueueMock.mock.calls[0][0]).not.toHaveProperty('keepPosition');
  });

  it('still rethrows a live 409 as MobileApiError when conflictOn409 is not set (unchanged behaviour)', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: false, error: 'Already submitted' }), { status: 409 }),
    );
    await expect(submitOrQueue(input)).rejects.toBeInstanceOf(MobileApiError);
  });

  it('carries conflictOn409 onto the queued item when queueing offline', async () => {
    setOnline(false);
    await submitOrQueue({ ...input, conflictOn409: true });
    expect(enqueueMock).toHaveBeenCalledWith(expect.objectContaining({ conflictOn409: true }));
  });

  it('queues without a conflictOn409 field at all when it is not set', async () => {
    setOnline(false);
    await submitOrQueue(input);
    const [enqueuedItem] = enqueueMock.mock.calls[0];
    expect(enqueuedItem).not.toHaveProperty('conflictOn409');
  });

  it('claims with a TTL of the DEFAULT write timeout + CLAIM_GRACE_MS when no timeoutMs is given', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: { id: 'srv-1' } }), { status: 201 }),
    );
    await submitOrQueue(input);
    expect(claimQueuedMock).toHaveBeenCalledWith('client-123', 45_000 + 10_000, null);
  });

  it('claims with a TTL derived from the ACTUAL timeoutMs used, not the default', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: { id: 'srv-1' } }), { status: 201 }),
    );
    await submitOrQueue({ ...input, timeoutMs: 5_000 });
    expect(claimQueuedMock).toHaveBeenCalledWith('client-123', 5_000 + 10_000, null);
  });

  it('threads the claimed stamp into removeQueued on success', async () => {
    claimQueuedMock.mockResolvedValueOnce({ ...input, method: 'POST', createdAt: Date.now(), claimedUntil: 999_999 });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: { id: 'srv-1' } }), { status: 201 }),
    );
    await submitOrQueue(input);
    expect(removeQueuedMock).toHaveBeenCalledWith('client-123', 999_999, null);
  });

  it('threads the claimed stamp into releaseClaim in finally', async () => {
    claimQueuedMock.mockResolvedValueOnce({ ...input, method: 'POST', createdAt: Date.now(), claimedUntil: 888_888 });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: { id: 'srv-1' } }), { status: 201 }),
    );
    await submitOrQueue(input);
    expect(releaseClaimMock).toHaveBeenCalledWith('client-123', 888_888, null);
  });

  it('calls removeQueued/releaseClaim with NO stamp when claimQueued could not claim anything', async () => {
    claimQueuedMock.mockResolvedValueOnce(null);
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: { id: 'srv-1' } }), { status: 201 }),
    );
    await submitOrQueue(input);
    expect(removeQueuedMock).toHaveBeenCalledWith('client-123', undefined, null);
    expect(releaseClaimMock).toHaveBeenCalledWith('client-123', undefined, null);
  });
});
