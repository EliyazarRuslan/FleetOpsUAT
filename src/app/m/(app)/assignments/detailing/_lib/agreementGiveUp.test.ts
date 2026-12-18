import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  order: [] as string[],
  queued: [] as unknown[],
  inFlight: new Set<string>(),
  claimable: true,
  submit: vi.fn(),
}));

vi.mock('@/lib/offline/queue', () => ({
  listQueued: vi.fn(async () => m.queued),
  isInFlight: (id: string) => m.inFlight.has(id),
  claimQueued: vi.fn(async (id: string) => {
    m.order.push(`claim ${id}`);
    const item = (m.queued as { id: string }[]).find((i) => i.id === id);
    return m.claimable && item ? { ...item, claimedUntil: 99 } : null;
  }),
  releaseClaim: vi.fn(async (id: string) => { m.order.push(`release ${id}`); }),
  removeQueued: vi.fn(async (id: string) => { m.order.push(`remove ${id}`); return true; }),
  discardQueued: vi.fn(async (id: string) => { m.order.push(`discard ${id}`); }),
}));
vi.mock('@/lib/offline/useOfflineQueue', () => ({ requestImmediateFlush: vi.fn() }));
vi.mock('@/lib/offline/submitOrQueue', () => ({
  submitOrQueue: async (input: unknown) => {
    m.order.push('unable');
    return m.submit(input);
  },
}));
vi.mock('@/lib/mobile/client', async (orig) => ({ ...(await orig<object>()), genId: () => 'cid', getMobileToken: () => 'tok' }));
vi.mock('@/lib/mobile/sessionOwner', () => ({ ownerScopedKey: (k: string) => `me:${k}` }));

import { giveUpAndMarkUnable } from './agreementOfflineSign';

const SIGN = {
  id: 'q-sign', kind: 'agreement-sign', failed: false, createdAt: 1,
  url: '/api/mobile/assignments/7/agreement-signing/sign', body: { signatureClientPhotoId: 'photo-1' },
};
const input = { assignmentId: '7', signingId: 's1', originalSha256: 'a'.repeat(64), reason: 'customer_refused' as const };

beforeEach(() => {
  m.order = [];
  m.queued = [SIGN];
  m.inFlight.clear();
  m.claimable = true;
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  m.submit.mockReset();
});

describe('giveUpAndMarkUnable', () => {
  it('holds the queued sign, saves the can\'t-sign, then drops the sign before its image', async () => {
    m.submit.mockResolvedValue({ status: 'queued' });
    await expect(giveUpAndMarkUnable(input)).resolves.toMatchObject({ status: 'queued' });
    expect(m.order).toEqual(['claim q-sign', 'unable', 'remove q-sign', 'discard photo-1']);
  });

  it('a failed can\'t-sign keeps the customer\'s signature queued as it was', async () => {
    m.submit.mockRejectedValue(new Error('500'));
    await expect(giveUpAndMarkUnable(input)).rejects.toThrow();
    expect(m.order).toEqual(['claim q-sign', 'unable', 'release q-sign']);
  });

  it('a sign being sent right now: nothing changes, in-flight', async () => {
    m.inFlight.add('q-sign');
    await expect(giveUpAndMarkUnable(input)).resolves.toEqual({ status: 'in-flight' });
    expect(m.order).toEqual([]);
    m.inFlight.clear();
    m.claimable = false; // another replayer holds a live claim
    await expect(giveUpAndMarkUnable(input)).resolves.toEqual({ status: 'in-flight' });
    expect(m.order).toEqual(['claim q-sign']);
    expect(m.submit).not.toHaveBeenCalled();
  });

  it('no queued sign: a plain can\'t-sign', async () => {
    m.queued = [];
    m.submit.mockResolvedValue({ status: 'sent', data: { signing: { status: 'unable' } } });
    await expect(giveUpAndMarkUnable(input)).resolves.toMatchObject({ status: 'unable' });
    expect(m.order).toEqual(['unable']);
  });
});
