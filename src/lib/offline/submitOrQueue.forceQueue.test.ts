/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const enqueueMock = vi.fn();
const markInFlightMock = vi.fn();
const claimQueuedMock = vi.fn().mockResolvedValue(null);
vi.mock('./queue', () => ({
  enqueue: (...args: unknown[]) => enqueueMock(...args),
  markInFlight: (...args: unknown[]) => markInFlightMock(...args),
  clearInFlight: vi.fn(),
  removeQueued: vi.fn().mockResolvedValue(true),
  claimQueued: (...args: unknown[]) => claimQueuedMock(...args),
  releaseClaim: vi.fn().mockResolvedValue(undefined),
  CLAIM_GRACE_MS: 10_000,
}));

const mobileRequestMock = vi.fn();
vi.mock('@/lib/mobile/client', async () => {
  const actual = await vi.importActual<typeof import('@/lib/mobile/client')>('@/lib/mobile/client');
  return { ...actual, mobileRequest: (...args: unknown[]) => mobileRequestMock(...args) };
});

import { submitOrQueue } from './submitOrQueue';

beforeEach(() => {
  enqueueMock.mockReset().mockResolvedValue(undefined);
  markInFlightMock.mockReset();
  claimQueuedMock.mockReset().mockResolvedValue(null);
  mobileRequestMock.mockReset().mockResolvedValue({ ok: true });
});

describe('submitOrQueue forceQueue', () => {
  it('queues without a network attempt even when the browser reports online', async () => {
    const outcome = await submitOrQueue({
      id: 'J1:start',
      url: '/api/mobile/assignments/J1/start',
      body: {},
      kind: 'job-start',
      forceQueue: true,
    });
    expect(outcome).toEqual({ status: 'queued' });
    expect(mobileRequestMock).not.toHaveBeenCalled();
    expect(claimQueuedMock).not.toHaveBeenCalled();
    expect(markInFlightMock).not.toHaveBeenCalled();
    expect(enqueueMock).toHaveBeenCalledTimes(1);
    expect(enqueueMock.mock.calls[0][0]).toMatchObject({
      id: 'J1:start',
      url: '/api/mobile/assignments/J1/start',
      method: 'POST',
      kind: 'job-start',
    });
    // `forceQueue` is an in-memory routing flag for submitOrQueue only — it
    // must never leak into the persisted queue record.
    expect(enqueueMock.mock.calls[0][0]).not.toHaveProperty('forceQueue');
  });

  it('still sends live when forceQueue is absent', async () => {
    const outcome = await submitOrQueue({
      id: 'J1:start',
      url: '/api/mobile/assignments/J1/start',
      body: {},
      kind: 'job-start',
    });
    expect(outcome).toEqual({ status: 'sent', data: { ok: true } });
    expect(mobileRequestMock).toHaveBeenCalledTimes(1);
    expect(enqueueMock).not.toHaveBeenCalled();
  });
});
