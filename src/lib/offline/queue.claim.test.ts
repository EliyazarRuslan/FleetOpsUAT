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
  removeQueued,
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

  it('with a matching stamp, releases the claim', async () => {
    await enqueue(makeItem('a'));
    const claimed = await claimQueued('a', 60_000);
    await releaseClaim('a', claimed!.claimedUntil);
    const [stored] = await listQueued();
    expect(stored.claimedUntil).toBeUndefined();
  });

  it('with a MISMATCHED stamp, is a no-op — does not release someone else\'s live claim', async () => {
    // Regression: submitOrQueue's claim can expire mid-flight and be
    // re-claimed by another replayer before this call's own finally runs —
    // releasing unconditionally would strip THEIR claim, not this call's
    // stale one.
    await enqueue(makeItem('a'));
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    const staleClaim = await claimQueued('a', 60_000);
    await releaseClaim('a'); // simulate the stale claim naturally expiring/clearing
    nowSpy.mockReturnValue(2_000_000);
    const freshClaim = await claimQueued('a', 60_000); // a different replayer re-claims it
    nowSpy.mockRestore();

    await releaseClaim('a', staleClaim!.claimedUntil);

    const [stored] = await listQueued();
    expect(stored.claimedUntil).toBe(freshClaim!.claimedUntil); // untouched — still live.
  });
});

describe('updateQueued', () => {
  it('applies fn to the current record, persists the result, and returns true', async () => {
    await enqueue(makeItem('a'));
    const wrote = await updateQueued('a', (current) => ({ ...current, attempts: (current.attempts ?? 0) + 1 }));
    expect(wrote).toBe(true);
    const [stored] = await listQueued();
    expect(stored.attempts).toBe(1);
  });

  it('writes nothing when the id has been deleted meanwhile', async () => {
    const fn = vi.fn(() => {
      throw new Error('must not be called with a stale get result once deleted');
    });
    await expect(updateQueued('deleted-id', fn as never)).resolves.toBe(false);
    expect(await listQueued()).toEqual([]);
  });

  it('skips the write and returns false when fn returns null', async () => {
    await enqueue(makeItem('a'));
    const wrote = await updateQueued('a', () => null);
    expect(wrote).toBe(false);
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

  it('does not clobber a fresh resubmission that reused the same id while this replayer was mid-send', async () => {
    // Regression for the identity race a re-review found: a write-back must
    // verify the record it is about to delete/mutate is still the SAME one
    // it claimed (same claimedUntil stamp), not just present-by-id — a
    // runner who discards a queued item and resubmits it, reusing the same
    // stable client id, while a slow in-flight replay of the discarded
    // item is still on the wire, must not have that fresh resubmission
    // silently deleted or mutated by the OLD replay's write-back.
    await enqueue(makeItem('a', { body: { hello: 'original' } }));
    let sawResubmit = false;
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      // Simulated concurrent event: the runner discarded 'a' on /m/sync and
      // resubmitted the SAME form, re-enqueuing under the SAME id 'a' —
      // all while THIS fetch (for the original claimed record) is in
      // flight.
      await removeQueued('a');
      await enqueue(makeItem('a', { body: { hello: 'resubmitted' } }));
      sawResubmit = true;
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    });

    const result = await flushQueue(() => 'tok');

    expect(sawResubmit).toBe(true);
    expect(fetchMock).toHaveBeenCalledOnce();
    // The write-back for the ORIGINAL (now-stale) claim must have no-op'd —
    // not counted as sent, and the fresh resubmission left untouched.
    expect(result).toEqual({ sent: 0, failed: 0 });
    const [item] = await listQueued();
    expect(item.body).toEqual({ hello: 'resubmitted' });
    expect(item.claimedUntil).toBeUndefined();
  });
});

describe('removeQueued with an expected claim stamp', () => {
  it('deletes the item when the stamp matches', async () => {
    await enqueue(makeItem('a'));
    const claimed = await claimQueued('a', 60_000);
    const removed = await removeQueued('a', claimed!.claimedUntil);
    expect(removed).toBe(true);
    expect(await listQueued()).toEqual([]);
  });

  it('is a no-op when the stamp does not match (e.g. a resubmission under the same id)', async () => {
    await enqueue(makeItem('a'));
    const staleClaim = await claimQueued('a', 60_000);
    // Simulate a discard + resubmit: a fresh record now sits under the
    // same id with a different (absent) claimedUntil.
    await removeQueued('a');
    await enqueue(makeItem('a', { body: { hello: 'fresh' } }));

    const removed = await removeQueued('a', staleClaim!.claimedUntil);

    expect(removed).toBe(false);
    const [item] = await listQueued();
    expect(item.body).toEqual({ hello: 'fresh' });
  });

  it('is a no-op (returns false) when the id is already gone', async () => {
    expect(await removeQueued('nope', 123)).toBe(false);
  });

  it('without a stamp, still deletes unconditionally (unchanged behaviour)', async () => {
    await enqueue(makeItem('a'));
    const removed = await removeQueued('a');
    expect(removed).toBe(true);
    expect(await listQueued()).toEqual([]);
  });
});

describe('flushQueue write-back stamp guard on non-success outcomes', () => {
  it('a transient-failure write-back also no-ops on a resubmission under the same id, leaving it untouched', async () => {
    await enqueue(makeItem('a', { body: { hello: 'original' } }));
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      await removeQueued('a');
      await enqueue(makeItem('a', { body: { hello: 'resubmitted' } }));
      return new Response('boom', { status: 500 });
    });

    const result = await flushQueue(() => 'tok');

    expect(fetchMock).toHaveBeenCalledOnce();
    // Not counted: the write-back no-op'd (stamp mismatch), so this pass's
    // return reflects only outcomes actually persisted against a still-
    // current record.
    expect(result).toEqual({ sent: 0, failed: 0 });
    const [item] = await listQueued();
    // Untouched by the stale write-back: no bookkeeping fields the 500
    // branch would have added (attempts/lastStatus/lastError).
    expect(item.body).toEqual({ hello: 'resubmitted' });
    expect(item.attempts).toBeUndefined();
    expect(item.lastStatus).toBeUndefined();
  });
});

// Unit fixtures run as one authenticated owner; real session isolation is covered by the audit regressions.
vi.mock('@/lib/mobile/sessionOwner', () => ({ currentOwnerId: () => 'test-owner', ownerFromToken: () => 'test-owner' }));
