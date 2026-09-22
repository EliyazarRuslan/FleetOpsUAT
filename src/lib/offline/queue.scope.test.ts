/** @vitest-environment jsdom */

/**
 * Regression coverage for the gap code review found in Task 1: a report that
 * queues offline and later drains in the BACKGROUND (`flushQueue`, not the
 * original live `submitOrQueue` attempt) must still clear its stable client
 * id. Otherwise a fresh mount after the drain reuses the stale id, and the
 * server's `(mobileUserId, clientReportId)` dedupe returns a false "success"
 * for what should be a brand-new report.
 */

import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installLocalStorageStub } from './testing/localStorageStub';
import { getStableClientId, stableClientIdKey } from './clientId';
import { clearQueue, discardQueued, enqueue, flushQueue, listQueued } from './queue';

function makeItem(overrides: Partial<Parameters<typeof enqueue>[0]> & { id: string }) {
  return {
    url: '/api/mobile/things',
    method: 'POST',
    body: { hello: 'world' },
    kind: 'thing',
    createdAt: Date.now(),
    ...overrides,
  };
}

beforeEach(async () => {
  installLocalStorageStub();
  await clearQueue();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('flushQueue clears the stable client id on drain', () => {
  it('clears the scoped client id once a scoped item is sent (2xx)', async () => {
    getStableClientId('breakdown:J1');
    await enqueue(makeItem({ id: 'client-1', scope: 'breakdown:J1' }));

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: { id: 'srv-1' } }), { status: 200 }),
    );

    await flushQueue(() => 'tok');

    expect(window.localStorage.getItem(stableClientIdKey('breakdown:J1'))).toBeNull();
  });

  it('clears the scoped client id on a 409 (server-side dedupe) drain too', async () => {
    getStableClientId('detailing:J2');
    await enqueue(makeItem({ id: 'client-2', scope: 'detailing:J2' }));

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: false, error: 'Already submitted' }), { status: 409 }),
    );

    await flushQueue(() => 'tok');

    expect(window.localStorage.getItem(stableClientIdKey('detailing:J2'))).toBeNull();
  });

  it('leaves the client id alone when the item carries no scope (e.g. a detailing draft save)', async () => {
    getStableClientId('detailing:J3');
    await enqueue(makeItem({ id: 'client-3:save', kind: 'detailing-save' }));

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: {} }), { status: 200 }),
    );

    await flushQueue(() => 'tok');

    expect(window.localStorage.getItem(stableClientIdKey('detailing:J3'))).toBeTruthy();
  });

  it('does not clear the client id when the drain attempt fails (500, item stays queued)', async () => {
    getStableClientId('breakdown:J4');
    await enqueue(makeItem({ id: 'client-4', scope: 'breakdown:J4' }));

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('server error', { status: 500 }));

    await flushQueue(() => 'tok');

    expect(window.localStorage.getItem(stableClientIdKey('breakdown:J4'))).toBeTruthy();
  });

  it('does not clear the client id on a conflictOn409 409 — the write did NOT reach the server as the caller intended', async () => {
    getStableClientId('voucher:7:draft');
    await enqueue(makeItem({ id: 'client-5', scope: 'voucher:7:draft', conflictOn409: true }));

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: false, error: 'Conflict' }), { status: 409 }),
    );

    await flushQueue(() => 'tok');

    expect(window.localStorage.getItem(stableClientIdKey('voucher:7:draft'))).toBeTruthy();
  });
});

describe('discardQueued clears the stable client id before deleting', () => {
  it("clears a discarded item's scope, so a resubmit under the same form mints a fresh id instead of reusing this one", async () => {
    // Regression for the identity race a re-review found: without this, a
    // runner who discards a queued write from /m/sync and then resubmits
    // the same form would reuse the SAME stable client id (still cached in
    // localStorage), landing the fresh resubmission under the exact id a
    // slow in-flight replay of the JUST-discarded item might still hold a
    // claim on — see queue.ts's `removeQueued` `expectedClaimedUntil` and
    // the module doc.
    getStableClientId('breakdown:J5');
    await enqueue(makeItem({ id: 'client-6', scope: 'breakdown:J5' }));

    await discardQueued('client-6');

    expect(window.localStorage.getItem(stableClientIdKey('breakdown:J5'))).toBeNull();
    expect(await listQueued()).toEqual([]);
  });

  it('discarding an item with no scope does not throw and still removes it', async () => {
    await enqueue(makeItem({ id: 'client-7', kind: 'detailing-save' }));
    await expect(discardQueued('client-7')).resolves.toBeUndefined();
    expect(await listQueued()).toEqual([]);
  });

  it('discarding a missing id is a harmless no-op', async () => {
    await expect(discardQueued('does-not-exist')).resolves.toBeUndefined();
  });
});

// Unit fixtures run as one authenticated owner; real session isolation is covered by the audit regressions.
vi.mock('@/lib/mobile/sessionOwner', () => ({ currentOwnerId: () => 'test-owner', ownerFromToken: () => 'test-owner' }));
