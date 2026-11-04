import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { MAX_VIEWS, TableViewsError, type ParsedDoc, type TableViewsDoc } from './schema';
import {
  mutateTableViews, opCreate, opDelete, opRename, opSetActive, opUpdate, tableViewsPrefKey, tableViewsQueryKey,
} from './store';
import { allowedColumnKeys, reconcileView } from './reconcile';
import { LOADED_ALL, NOW, TEST_CONFIG, UUID_A, UUID_B, namedView } from '@/test/tableViewsFixtures';

const STD = reconcileView(null, TEST_CONFIG, { allowedKeys: allowedColumnKeys(TEST_CONFIG, LOADED_ALL) }).state;
const uuid = (n: number) => `${n.toString(16).padStart(8, '0')}-0000-4000-8000-000000000000`;

interface Call { method: string; url: string; body?: { key: string; value: TableViewsDoc } }

function stubServer(stored: unknown, opts: { putStatus?: number } = {}) {
  const calls: Call[] = [];
  let value = stored;
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, url: String(input), body });
    if (method === 'PUT') {
      if (opts.putStatus && opts.putStatus !== 200) {
        return new Response(JSON.stringify({ success: false, error: 'Preference value too large' }), { status: opts.putStatus });
      }
      value = body.value;
      return new Response(JSON.stringify({ success: true }));
    }
    return new Response(JSON.stringify({ success: true, data: { key: 'k', value } }));
  }));
  return { calls, setStored: (v: unknown) => { value = v; } };
}

afterEach(() => vi.unstubAllGlobals());

describe('keys and isolation', () => {
  it('uses one pref key per table, never containing a user id', () => {
    expect(tableViewsPrefKey('fleet-cce-listing')).toBe('table-views:fleet-cce-listing');
    expect(() => tableViewsPrefKey('Bad Id')).toThrow();
  });
  it('scopes the client cache by user id', () => {
    expect(tableViewsQueryKey(7, 'x')).toEqual(['table-views', 7, 'x']);
    expect(tableViewsQueryKey(7, 'x')).not.toEqual(tableViewsQueryKey(8, 'x'));
  });
});

describe('mutateTableViews (read-modify-write)', () => {
  it('reads fresh before writing and keeps a view added elsewhere', async () => {
    const qc = new QueryClient();
    const server = stubServer({ v: 1, views: [namedView()], activeViewId: null });
    // Stale cache: only our view. Server meanwhile gained another one.
    const stale: ParsedDoc = { kind: 'ok', doc: { v: 1, views: [namedView()], activeViewId: null }, droppedViews: 0 };
    qc.setQueryData<ParsedDoc>(tableViewsQueryKey(1, 'test-table'), () => stale);
    server.setStored({ v: 1, views: [namedView(), namedView({ id: UUID_B, name: 'From other tab' })], activeViewId: null });

    await mutateTableViews(qc, 1, 'test-table', opRename(UUID_A, 'Renamed', NOW));

    expect(server.calls.map((c) => c.method)).toEqual(['GET', 'PUT']);
    expect(server.calls[0].url).toBe('/api/user-preferences?key=table-views%3Atest-table');
    const put = server.calls[1].body!;
    expect(put.key).toBe('table-views:test-table');
    expect(put.value.views.map((v) => v.name)).toEqual(['Renamed', 'From other tab']);
    const cached = qc.getQueryData<ParsedDoc>(tableViewsQueryKey(1, 'test-table'));
    expect(cached?.kind === 'ok' && cached.doc.views).toHaveLength(2);
  });

  it('never writes over a newer-version document', async () => {
    const server = stubServer({ v: 2, views: [] });
    await expect(mutateTableViews(new QueryClient(), 1, 'test-table', opSetActive(null))).rejects.toMatchObject({ code: 'newer' });
    expect(server.calls.map((c) => c.method)).toEqual(['GET']);
  });

  it('starts from an empty document when stored JSON is corrupt', async () => {
    const server = stubServer('not-a-doc');
    await mutateTableViews(new QueryClient(), 1, 'test-table', opCreate('First', STD, UUID_A, NOW));
    expect(server.calls[1].body!.value).toMatchObject({ v: 1, activeViewId: UUID_A, views: [{ name: 'First' }] });
  });

  it('surfaces a failed PUT and leaves the cache untouched', async () => {
    const qc = new QueryClient();
    stubServer({ v: 1, views: [], activeViewId: null }, { putStatus: 400 });
    await expect(mutateTableViews(qc, 1, 'test-table', opCreate('First', STD, UUID_A, NOW))).rejects.toThrow('Preference value too large');
    const cached = qc.getQueryData<ParsedDoc>(tableViewsQueryKey(1, 'test-table'));
    expect(cached?.kind === 'ok' && cached.doc.views).toEqual([]);
  });

  it('refuses an over-budget document before any PUT', async () => {
    const huge = Array.from({ length: MAX_VIEWS - 1 }, (_, i) => namedView({
      id: uuid(i + 10), name: `V${i}`,
      columns: Array.from({ length: 40 }, (_, c) => ({ key: `${'k'.repeat(44)}${String(c).padStart(4, '0')}`, visible: true, width: 1200 })),
      filters: Object.fromEntries(['a', 'b', 'c', 'd', 'e'].map((f) => [f, 'x'.repeat(100)])),
    }));
    const server = stubServer({ v: 1, views: huge, activeViewId: null });
    const big = { ...STD, filters: { type: 'PV' } };
    const state = { ...big, columns: Array.from({ length: 40 }, (_, c) => ({ key: `${'k'.repeat(44)}${String(c).padStart(4, '0')}`, visible: true, width: 1200 })) };
    await expect(mutateTableViews(new QueryClient(), 1, 'test-table', opCreate('Last', state, UUID_A, NOW)))
      .rejects.toMatchObject({ code: 'too-large', message: 'You have too many saved views. Delete one first.' });
    expect(server.calls.filter((c) => c.method === 'PUT')).toHaveLength(0);
  });
});

describe('mutateTableViews: same-tab serialization', () => {
  /** A server whose first PUT is slow, so unserialized writes would interleave. */
  function slowFirstPut() {
    let value: unknown = { v: 1, views: [], activeViewId: null };
    let puts = 0;
    const order: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        puts += 1;
        const mine = puts;
        order.push(`put${mine}:start`);
        if (mine === 1) await new Promise((r) => setTimeout(r, 30));
        value = JSON.parse(String(init.body)).value;
        order.push(`put${mine}:end`);
        return new Response(JSON.stringify({ success: true }));
      }
      order.push('get');
      return new Response(JSON.stringify({ success: true, data: { key: 'k', value } }));
    }));
    return { stored: () => value as TableViewsDoc, order };
  }

  it('an interleaved setActive and create keep the created view', async () => {
    const server = slowFirstPut();
    const qc = new QueryClient();
    const pointer = mutateTableViews(qc, 1, 'test-table', opSetActive(null));
    const create = mutateTableViews(qc, 1, 'test-table', opCreate('Kept', STD, UUID_A, NOW));
    await Promise.all([pointer, create]);
    expect(server.stored().views.map((v) => v.name)).toEqual(['Kept']);
    expect(server.stored().activeViewId).toBe(UUID_A);
    // The second write read only after the first finished.
    expect(server.order).toEqual(['get', 'put1:start', 'put1:end', 'get', 'put2:start', 'put2:end']);
  });

  it('a failed write does not block the next one', async () => {
    let n = 0;
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        n += 1;
        if (n === 1) return new Response(JSON.stringify({ success: false, error: 'boom' }), { status: 500 });
        return new Response(JSON.stringify({ success: true }));
      }
      return new Response(JSON.stringify({ success: true, data: { key: 'k', value: null } }));
    }));
    const qc = new QueryClient();
    const first = mutateTableViews(qc, 1, 'test-table', opSetActive(null));
    const second = mutateTableViews(qc, 1, 'test-table', opCreate('After', STD, UUID_B, NOW));
    await expect(first).rejects.toThrow('boom');
    await expect(second).resolves.toMatchObject({ views: [{ name: 'After' }] });
  });

  it('a hung request that times out fails its write and the lane proceeds', async () => {
    const controllers: AbortController[] = [];
    vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => {
      const c = new AbortController();
      controllers.push(c);
      return c.signal;
    });
    let gets = 0;
    vi.stubGlobal('fetch', vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'PUT') return Promise.resolve(new Response(JSON.stringify({ success: true })));
      gets += 1;
      if (gets === 1) {
        // The first GET hangs until its timeout signal fires.
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
        });
      }
      return Promise.resolve(new Response(JSON.stringify({ success: true, data: { key: 'k', value: null } })));
    }));
    try {
      const qc = new QueryClient();
      const hung = mutateTableViews(qc, 1, 'test-table', opSetActive(null));
      const next = mutateTableViews(qc, 1, 'test-table', opCreate('After', STD, UUID_B, NOW));
      await vi.waitFor(() => expect(controllers).toHaveLength(1));
      controllers[0].abort(new DOMException('signal timed out', 'TimeoutError'));
      await expect(hung).rejects.toThrow(/timed out/);
      await expect(next).resolves.toMatchObject({ views: [{ name: 'After' }] });
    } finally {
      vi.restoreAllMocks();
    }
  });

  it('does not serialize across users or tables', async () => {
    const server = slowFirstPut();
    const qc = new QueryClient();
    const slow = mutateTableViews(qc, 1, 'test-table', opSetActive(null));
    const other = mutateTableViews(qc, 2, 'test-table', opSetActive(null));
    await Promise.all([slow, other]);
    expect(server.order.slice(0, 3)).toEqual(['get', 'get', 'put1:start']);
  });
});

describe('document operations', () => {
  const base: TableViewsDoc = { v: 1, views: [namedView()], activeViewId: UUID_A };

  it('creates a view from the working state and makes it active', () => {
    const doc = opCreate(' New ', { ...STD, filters: { type: 'CV', pic: '' } }, UUID_B, NOW)(base);
    expect(doc.activeViewId).toBe(UUID_B);
    expect(doc.views[1]).toMatchObject({ id: UUID_B, name: 'New', filters: { type: 'CV' }, sort: null });
    expect(base.views).toHaveLength(1);
  });

  it('rejects a duplicate name on create and rename', () => {
    expect(() => opCreate('mine', STD, UUID_B, NOW)(base)).toThrow(TableViewsError);
    const two = opCreate('Two', STD, UUID_B, NOW)(base);
    expect(() => opRename(UUID_B, 'MINE', NOW)(two)).toThrow(/already exists/);
  });

  it('enforces the 12-view cap', () => {
    const full: TableViewsDoc = { v: 1, views: Array.from({ length: MAX_VIEWS }, (_, i) => namedView({ id: uuid(i + 1), name: `V${i}` })), activeViewId: null };
    expect(() => opCreate('Thirteenth', STD, UUID_B, '2026-11-02T00:00:00.000Z')(full)).toThrow(/up to 12/);
  });

  it('updates only the target view content and keeps its name/created date', () => {
    const later = '2026-11-03T00:00:00.000Z';
    const doc = opUpdate(UUID_A, { ...STD, sort: { key: 'customer', dir: 'asc' } }, later)(base);
    expect(doc.views[0]).toMatchObject({ id: UUID_A, name: 'Mine', createdAt: NOW, updatedAt: later, sort: { key: 'customer', dir: 'asc' } });
    expect(() => opUpdate(UUID_B, STD, later)(base)).toThrow(/no longer exists/);
  });

  it('deleting the active view falls back to Standard', () => {
    expect(opDelete(UUID_A)(base)).toEqual({ v: 1, views: [], activeViewId: null });
  });

  it('points at an existing view or Standard', () => {
    expect(opSetActive(UUID_B)(base).activeViewId).toBeNull();
    expect(opSetActive(null)(base).activeViewId).toBeNull();
    expect(opSetActive(UUID_A)({ ...base, activeViewId: null }).activeViewId).toBe(UUID_A);
  });
});
