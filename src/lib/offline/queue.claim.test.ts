// src/lib/offline/queue.claim.test.ts
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  claimQueued,
  clearQueue,
  enqueue,
  flushQueue,
  listQueued,
  releaseClaim,
  resetBackoff,
  updateQueued,
} from './queue';

function makeItem(id: string, overrides: Partial<Parameters<typeof enqueue>[0]> = {}) {
  return {
    id,
    url: `/api/mobile/things/${id}`,
    method: 'POST',
    body: { hello: id },
    kind: 'thing',
    createdAt: Date.now(),
    ...overrides,
  };
}

beforeEach(async () => {
  await clearQueue();
  resetBackoff();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('claimQueued', () => {
  it('returns null for a missing id', async () => {
    expect(await claimQueued('nope')).toBeNull();
  });

  it('stamps the item with a claimedUntil in the future and returns it', async () => {
    await enqueue(makeItem('a'));
    const before = Date.now();
    const claimed = await claimQueued('a', 5000);
    expect(claimed).not.toBeNull();
    expect(claimed!.claimedUntil).toBeGreaterThanOrEqual(before + 5000);
    const [stored] = await listQueued();
    expect(stored.claimedUntil).toBe(claimed!.claimedUntil);
  });

  it('two concurrent claims on the same id: exactly one wins', async () => {
    await enqueue(makeItem('a'));
    const [first, second] = await Promise.all([claimQueued('a', 5000), claimQueued('a', 5000)]);
    const winners = [first, second].filter((r) => r !== null);
    expect(winners).toHaveLength(1);
  });

  it('a fresh claim attempt fails while the previous claim has not expired', async () => {
    await enqueue(makeItem('a'));
    await claimQueued('a', 60_000);
    expect(await claimQueued('a', 60_000)).toBeNull();
  });

  it('claiming succeeds again once the previous stamp has expired', async () => {
    await enqueue(makeItem('a'));
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    await claimQueued('a', 1000);
    nowSpy.mockReturnValue(1_000_000 + 1001);
    const claimed = await claimQueued('a', 1000);
    expect(claimed).not.toBeNull();
  });
});

describe('releaseClaim', () => {
  it('removes the claimedUntil stamp', async () => {
    await enqueue(makeItem('a'));
    await claimQueued('a', 60_000);
    await releaseClaim('a');
    const [stored] = await listQueued();
    expect(stored.claimedUntil).toBeUndefined();
  });

  it('is a no-op for a missing id', async () => {
    await expect(releaseClaim('nope')).resolves.toBeUndefined();
  });
});

describe('updateQueued', () => {
  it('applies fn to the current record and persists the result', async () => {
    await enqueue(makeItem('a'));
    await updateQueued('a', (current) => ({ ...current, attempts: (current.attempts ?? 0) + 1 }));
    const [stored] = await listQueued();
    expect(stored.attempts).toBe(1);
  });

  it('writes nothing when the id has been deleted meanwhile', async () => {
    const fn = vi.fn(() => {
      throw new Error('must not be called with a stale get result once deleted');
    });
    await expect(updateQueued('deleted-id', fn as never)).resolves.toBeUndefined();
    expect(await listQueued()).toEqual([]);
  });

  it('skips the write when fn returns null', async () => {
    await enqueue(makeItem('a'));
    await updateQueued('a', () => null);
    const [stored] = await listQueued();
    expect(stored.attempts).toBeUndefined();
  });
});

describe('flushQueue claim interaction', () => {
  it('skips an item claimed by another replayer, and sends it once the claim expires', async () => {
    await enqueue(makeItem('a'));
    // Simulate another replayer (e.g. the worker) holding a live claim.
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    await claimQueued('a', 60_000);
    nowSpy.mockRestore();

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ success: true }), { status: 200 }));

    const stillClaimed = vi.spyOn(Date, 'now').mockReturnValue(1_000_000 + 1000); // well within the 60s claim
    const skippedPass = await flushQueue(() => 'tok');
    expect(skippedPass).toEqual({ sent: 0, failed: 0 });
    expect(fetchMock).not.toHaveBeenCalled();
    stillClaimed.mockRestore();

    const expired = vi.spyOn(Date, 'now').mockReturnValue(1_000_000 + 61_000); // past the 60s claim
    const sentPass = await flushQueue(() => 'tok');
    expect(sentPass).toEqual({ sent: 1, failed: 0 });
    expect(fetchMock).toHaveBeenCalledOnce();
    expired.mockRestore();
  });
});
