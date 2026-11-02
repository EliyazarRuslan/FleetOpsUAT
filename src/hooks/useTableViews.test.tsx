// @vitest-environment jsdom
import React, { useEffect, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useTableViews, type UseTableViewsResult } from './useTableViews';
import { hasUnsavedChanges } from './useUnsavedGuard';
import type { ViewSort } from '@/lib/tableViews/schema';
import type { TablePermissions } from '@/lib/tableViews/types';
import { LOADED_ALL, LOADED_NONE, LOADING, TEST_CONFIG, UUID_A, UUID_B, namedView } from '@/test/tableViewsFixtures';

interface ServerState {
  userId: number;
  docs: Record<number, unknown>;
  calls: Array<{ method: string; url: string; body?: unknown }>;
  /** Number of upcoming PUTs to fail with a 500. */
  failPuts?: number;
}

function stubServer(server: ServerState) {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    server.calls.push({ method, url, body });
    if (url.startsWith('/api/auth/me')) return new Response(JSON.stringify({ success: true, data: { id: server.userId } }));
    if (method === 'PUT') {
      if (server.failPuts) {
        server.failPuts -= 1;
        return new Response(JSON.stringify({ success: false, error: 'Write failed' }), { status: 500 });
      }
      server.docs[server.userId] = body.value;
      return new Response(JSON.stringify({ success: true }));
    }
    return new Response(JSON.stringify({ success: true, data: { key: 'k', value: server.docs[server.userId] ?? null } }));
  }));
}

interface HarnessProps {
  permissions?: TablePermissions;
  onResult: (r: UseTableViewsResult, page: { sort: ViewSort; filters: Record<string, string>; panel: ViewSort[] }) => void;
  withPanels?: boolean;
}

function Harness({ permissions = LOADED_ALL, onResult, withPanels }: HarnessProps) {
  const [sort, setSort] = useState<ViewSort>(null);
  const [filters, setFilters] = useState<Record<string, string>>({ type: '', pic: '' });
  const [panel, setPanel] = useState<ViewSort[]>([]);
  const views = useTableViews({
    config: TEST_CONFIG,
    permissions,
    sort: { value: sort, onChange: setSort },
    filters: { value: filters, onChange: setFilters },
    onApplied: withPanels ? () => setPanel([]) : undefined,
  });
  // Report after commit, not during render (a parent callback in render is a side effect).
  useEffect(() => { onResult(views, { sort, filters, panel }); });
  return (
    <>
      <button type="button" data-testid="sort" onClick={() => setSort({ key: 'customer', dir: 'asc' })} />
      <button type="button" data-testid="panel" onClick={() => setPanel([{ key: 'model', dir: 'asc' }])} />
    </>
  );
}

function setup(server: ServerState, props: Partial<HarnessProps> = {}, client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  stubServer(server);
  const latest: { r?: UseTableViewsResult; page?: Parameters<HarnessProps['onResult']>[1] } = {};
  const utils = render(
    <QueryClientProvider client={client}>
      <Harness {...props} onResult={(r, page) => { latest.r = r; latest.page = page; }} />
    </QueryClientProvider>,
  );
  return { latest, client, utils, rerender: (p: Partial<HarnessProps>) => utils.rerender(
    <QueryClientProvider client={client}>
      <Harness {...props} {...p} onResult={(r, page) => { latest.r = r; latest.page = page; }} />
    </QueryClientProvider>,
  ) };
}

const prefGets = (s: ServerState) => s.calls.filter((c) => c.url.startsWith('/api/user-preferences') && c.method === 'GET');

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('useTableViews: user isolation', () => {
  it('does not read views until the user id is confirmed, and keys the cache by user id', async () => {
    const server: ServerState = { userId: 5, docs: { 5: { v: 1, views: [namedView()], activeViewId: UUID_A } }, calls: [] };
    const { latest, client } = setup(server);
    expect(prefGets(server)).toHaveLength(0);
    await waitFor(() => expect(latest.r?.status).toBe('ready'));
    const authIdx = server.calls.findIndex((c) => c.url.startsWith('/api/auth/me'));
    const prefIdx = server.calls.findIndex((c) => c.url.startsWith('/api/user-preferences'));
    expect(authIdx).toBeLessThan(prefIdx);
    expect(prefGets(server)[0].url).toBe('/api/user-preferences?key=table-views%3Atest-table');
    expect(client.getQueryData(['table-views', 5, 'test-table'])).toBeTruthy();
    expect(latest.r?.activeView?.name).toBe('Mine');
  });

  it('never serves a previous user\'s cached views after a switch without reload', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    // Left over from user 1's session: identity and their views.
    client.setQueryData(['auth-me'], { success: true, data: { id: 1 } });
    client.setQueryData(['table-views', 1, 'test-table'], { kind: 'ok', doc: { v: 1, views: [namedView({ name: 'User one secret' })], activeViewId: UUID_A }, droppedViews: 0 });
    const server: ServerState = { userId: 2, docs: { 2: { v: 1, views: [namedView({ id: UUID_B, name: 'User two' })], activeViewId: UUID_B } }, calls: [] };
    const seen: string[] = [];
    stubServer(server);
    render(<QueryClientProvider client={client}><Harness onResult={(r) => seen.push(...r.views.map((v) => v.name))} /></QueryClientProvider>);
    await waitFor(() => expect(seen).toContain('User two'));
    expect(seen).not.toContain('User one secret');
  });
});

describe('useTableViews: restore and permissions', () => {
  it('restores the last active view, including its sort and filters', async () => {
    const server: ServerState = { userId: 5, docs: { 5: { v: 1, views: [namedView()], activeViewId: UUID_A } }, calls: [] };
    const { latest } = setup(server);
    await waitFor(() => expect(latest.r?.status).toBe('ready'));
    expect(latest.page?.sort).toEqual({ key: 'model', dir: 'desc' });
    expect(latest.page?.filters).toEqual({ type: 'PV', pic: '' });
    expect(latest.r?.columns.map((c) => c.key)).toEqual(['vehicle', 'model', 'cost', 'actions']);
    expect(latest.r?.isDirty).toBe(false);
  });

  it('shows nothing gated while permissions load, then restores the column at its saved place', async () => {
    const gated = namedView({ columns: [{ key: 'cost', visible: true }, { key: 'model', visible: true }] });
    const server: ServerState = { userId: 5, docs: { 5: { v: 1, views: [gated], activeViewId: UUID_A } }, calls: [] };
    const { latest, rerender } = setup(server, { permissions: LOADING });
    await waitFor(() => expect(prefGets(server)).toHaveLength(1));
    expect(latest.r?.status).toBe('loading');
    expect(latest.r?.columns.map((c) => c.key)).not.toContain('cost');
    rerender({ permissions: LOADED_NONE });
    await waitFor(() => expect(latest.r?.status).toBe('ready'));
    expect(latest.r?.columns.map((c) => c.key)).not.toContain('cost');
    expect(latest.r?.managerColumns.map((c) => c.key)).not.toContain('cost');
    rerender({ permissions: LOADED_ALL });
    expect(latest.r?.columns.map((c) => c.key).slice(0, 3)).toEqual(['vehicle', 'customer', 'cost']);
  });

  it('is read-only for a newer stored version and never writes', async () => {
    const server: ServerState = { userId: 5, docs: { 5: { v: 9, views: [] } }, calls: [] };
    const { latest } = setup(server);
    await waitFor(() => expect(latest.r?.status).toBe('readonly'));
    let ok = true;
    await act(async () => { ok = await latest.r!.saveAsNew('Nope'); });
    expect(ok).toBe(false);
    expect(server.calls.some((c) => c.method === 'PUT')).toBe(false);
    expect(latest.r?.columns.map((c) => c.key)).toEqual(['vehicle', 'customer', 'model', 'cost', 'actions']);
  });

  it('corrupt stored JSON falls back to Standard', async () => {
    const server: ServerState = { userId: 5, docs: { 5: 'corrupt' }, calls: [] };
    const { latest } = setup(server);
    await waitFor(() => expect(latest.r?.status).toBe('ready'));
    expect(latest.r?.activeView).toBeNull();
    expect(latest.r?.views).toEqual([]);
  });
});

describe('useTableViews: editing and saving', () => {
  async function ready(server: ServerState, props: Partial<HarnessProps> = {}) {
    const ctx = setup(server, props);
    await waitFor(() => expect(ctx.latest.r?.status).toBe('ready'));
    return ctx;
  }

  it('tracks dirty reasons and Save as / Update / Reset / Rename / Delete', async () => {
    const server: ServerState = { userId: 5, docs: {}, calls: [] };
    const { latest, utils } = await ready(server);
    expect(latest.r?.isDirty).toBe(false);

    act(() => latest.r!.setColumnVisible('model', false));
    act(() => latest.r!.setColumnWidth('customer', 260));
    expect(latest.r?.dirtyReasons).toEqual(['columns', 'widths']);
    act(() => utils.getByTestId('sort').click());
    expect(latest.r?.dirtyReasons).toContain('sort');
    // Nothing persisted by edits.
    expect(server.calls.some((c) => c.method === 'PUT')).toBe(false);

    await act(async () => { await latest.r!.saveAsNew('Wide customer'); });
    expect(latest.r?.activeView?.name).toBe('Wide customer');
    expect(latest.r?.isDirty).toBe(false);
    const saved = (server.docs[5] as { views: Array<{ columns: unknown; sort: unknown }> }).views[0];
    expect(saved.sort).toEqual({ key: 'customer', dir: 'asc' });
    expect(saved.columns).toContainEqual({ key: 'customer', visible: true, width: 260 });

    act(() => latest.r!.setColumnWidth('customer', 300));
    expect(latest.r?.isDirty).toBe(true);
    await act(async () => { await latest.r!.updateActiveView(); });
    expect(latest.r?.isDirty).toBe(false);
    expect((server.docs[5] as { views: Array<{ columns: unknown }> }).views[0].columns).toContainEqual({ key: 'customer', visible: true, width: 300 });

    await act(async () => { await latest.r!.renameView(latest.r!.activeView!.id, 'Renamed'); });
    expect(latest.r?.activeView?.name).toBe('Renamed');

    act(() => latest.r!.resetToStandard());
    expect(latest.r?.activeView).toBeNull();
    expect(latest.page?.sort).toBeNull();
    expect(latest.r?.columns.find((c) => c.key === 'customer')?.width).toBe(200);
    expect(latest.r?.views).toHaveLength(1);

    const id = latest.r!.views[0].id;
    act(() => latest.r!.selectView(id));
    expect(latest.r?.columns.find((c) => c.key === 'customer')?.width).toBe(300);
    await act(async () => { await latest.r!.deleteView(id); });
    expect(latest.r?.views).toEqual([]);
    expect(latest.r?.activeView).toBeNull();
    // What is on screen stays; it is now unsaved against Standard.
    expect(latest.r?.columns.find((c) => c.key === 'customer')?.width).toBe(300);
    expect(latest.r?.isDirty).toBe(true);
  });

  it('registers with the unsaved-changes counter only while the layout is dirty', async () => {
    const server: ServerState = { userId: 5, docs: {}, calls: [] };
    const { latest, utils } = await ready(server);
    act(() => utils.getByTestId('sort').click());
    expect(latest.r?.dirtyReasons).toEqual(['sort']);
    expect(hasUnsavedChanges()).toBe(false);
    act(() => latest.r!.setColumnWidth('customer', 260));
    expect(hasUnsavedChanges()).toBe(true);
    act(() => latest.r!.discardChanges());
    expect(hasUnsavedChanges()).toBe(false);
  });

  it('discard returns to the baseline', async () => {
    const server: ServerState = { userId: 5, docs: { 5: { v: 1, views: [namedView()], activeViewId: UUID_A } }, calls: [] };
    const { latest, utils } = await ready(server);
    act(() => latest.r!.moveColumn('cost', 1));
    act(() => utils.getByTestId('sort').click());
    expect(latest.r?.dirtyReasons).toEqual(['order', 'sort']);
    act(() => latest.r!.discardChanges());
    expect(latest.r?.isDirty).toBe(false);
    expect(latest.page?.sort).toEqual({ key: 'model', dir: 'desc' });
  });

  it('per-panel sorts are session-only: never dirty, kept by Save/Update, cleared by apply, discard and reset', async () => {
    const server: ServerState = { userId: 5, docs: { 5: { v: 1, views: [namedView()], activeViewId: UUID_A } }, calls: [] };
    const { latest, utils } = await ready(server, { withPanels: true });
    act(() => utils.getByTestId('panel').click());
    expect(latest.r?.isDirty).toBe(false);
    expect(latest.r?.dirtyReasons).toEqual([]);

    act(() => latest.r!.setColumnWidth('customer', 260));
    await act(async () => { await latest.r!.updateActiveView(); });
    expect(latest.page?.panel).toEqual([{ key: 'model', dir: 'asc' }]);
    await act(async () => { await latest.r!.saveAsNew('Copy'); });
    expect(latest.page?.panel).toEqual([{ key: 'model', dir: 'asc' }]);
    // Saved content never includes panel sorts: the view keeps its default sort.
    const docAfter = server.docs[5] as { views: Array<{ name: string; sort: unknown }> };
    expect(docAfter.views.find((v) => v.name === 'Copy')?.sort).toEqual({ key: 'model', dir: 'desc' });

    act(() => latest.r!.selectView(UUID_A));
    expect(latest.page?.panel).toEqual([]);

    act(() => utils.getByTestId('panel').click());
    act(() => latest.r!.discardChanges());
    expect(latest.page?.panel).toEqual([]);

    act(() => utils.getByTestId('panel').click());
    act(() => latest.r!.resetToStandard());
    expect(latest.page?.panel).toEqual([]);
  });

  it('remembers the selected view as the pointer (debounced), without changing view content', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const server: ServerState = { userId: 5, docs: { 5: { v: 1, views: [namedView()], activeViewId: null } }, calls: [] };
      const { latest } = await ready(server);
      act(() => latest.r!.selectView(UUID_A));
      await act(async () => { await vi.advanceTimersByTimeAsync(700); });
      await waitFor(() => expect((server.docs[5] as { activeViewId: string }).activeViewId).toBe(UUID_A));
      expect((server.docs[5] as { views: unknown[] }).views).toEqual([namedView()]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a save cancels the pending pointer write, so it cannot overwrite the new active view', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const server: ServerState = { userId: 5, docs: { 5: { v: 1, views: [namedView()], activeViewId: null } }, calls: [] };
      const { latest } = await ready(server);
      act(() => latest.r!.selectView(UUID_A));
      await act(async () => { await latest.r!.saveAsNew('Fresh'); });
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
      const doc = server.docs[5] as { activeViewId: string; views: Array<{ id: string; name: string }> };
      expect(doc.views.map((v) => v.name)).toEqual(['Mine', 'Fresh']);
      expect(doc.activeViewId).toBe(doc.views[1].id);
      expect(server.calls.filter((c) => c.method === 'PUT')).toHaveLength(1);
      expect(latest.r?.activeView?.name).toBe('Fresh');
    } finally {
      vi.useRealTimers();
    }
  });

  it('a pending pointer is folded into the next explicit write rather than lost', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const server: ServerState = { userId: 5, docs: { 5: { v: 1, views: [namedView()], activeViewId: null } }, calls: [] };
      const { latest } = await ready(server);
      act(() => latest.r!.selectView(UUID_A));
      await act(async () => { await latest.r!.renameView(UUID_A, 'Renamed'); });
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
      expect(server.docs[5]).toMatchObject({ activeViewId: UUID_A, views: [{ name: 'Renamed' }] });
      expect(server.calls.filter((c) => c.method === 'PUT')).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a failed explicit write puts the taken-over pending pointer back', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const server: ServerState = { userId: 5, docs: { 5: { v: 1, views: [namedView()], activeViewId: null } }, calls: [] };
      const { latest } = await ready(server);
      act(() => latest.r!.selectView(UUID_A));
      server.failPuts = 1;
      await act(async () => { await latest.r!.renameView(UUID_A, 'Renamed'); });
      expect(latest.r?.error).toBe('Write failed');
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
      await waitFor(() => expect((server.docs[5] as { activeViewId: string }).activeViewId).toBe(UUID_A));
      // The rename itself was not retried; only the pointer landed.
      expect((server.docs[5] as { views: Array<{ name: string }> }).views[0].name).toBe('Mine');
    } finally {
      err.mockRestore();
      vi.useRealTimers();
    }
  });
});
