/**
 * Isolated from swReplay.test.ts on purpose: `queue.ts` caches its IndexedDB
 * connection at module scope for the lifetime of the test file, and this
 * test needs to `indexedDB.deleteDatabase(...)` the very DB that connection
 * holds open — sharing a file with tests that already opened it via
 * `enqueue`/`clearQueue` would leave the delete permanently blocked (the
 * connection never closes). A fresh test file gets a fresh module registry,
 * so nothing has opened either DB yet when this test deletes them.
 */
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { enqueue, listQueued } from './queue';

const SW_REPLAY_PATH = path.resolve(process.cwd(), 'public/sw-replay.js');

async function deleteDbIfPresent(name: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
    req.onblocked = () => resolve();
  });
}

describe('sw-replay: never creates or migrates the page schema', () => {
  it('a missing DB makes replay() a no-op, and the page can still create it afterwards', async () => {
    await deleteDbIfPresent('fleetops-offline');
    await deleteDbIfPresent('fleetops-query-cache');

    (globalThis as unknown as { self: unknown }).self = {
      registration: { sync: { register: () => Promise.resolve() } },
      addEventListener: () => undefined,
    };
    const url = `${pathToFileURL(SW_REPLAY_PATH).href}?t=${Date.now()}-${Math.random()}`;
    await import(/* @vite-ignore */ url);
    const { replay } = (globalThis as unknown as { self: { __swReplay: { replay: () => Promise<{ incomplete: boolean }> } } })
      .self.__swReplay;

    const result = await replay();
    expect(result).toEqual({ incomplete: false });

    // The worker's aborted open must not have left the DB half-created —
    // the page's own openDb (via enqueue, first use in THIS file) still
    // creates it normally afterwards.
    await enqueue({
      id: 'after',
      ownerId: 'test-owner',
      url: '/api/mobile/things/after',
      method: 'POST',
      body: {},
      kind: 'thing',
      createdAt: Date.now(),
    });
    expect(await listQueued('test-owner')).toHaveLength(1);
  });
});
