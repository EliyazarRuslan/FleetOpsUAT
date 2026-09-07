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
import { clearQueue, enqueue, flushQueue } from './queue';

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
