// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { SearchGroup } from '@/lib/search/constants';
import { RECORD_SEARCH_DEBOUNCE_MS, useRecordSearch } from './useRecordSearch';

interface Deferred {
  url: string;
  signal: AbortSignal;
  resolve: (body: unknown, status?: number) => void;
  reject: (err: unknown) => void;
}

let calls: Deferred[];
const fetchMock = vi.fn((url: string, init: RequestInit) => new Promise<Response>((res, rej) => {
  calls.push({
    url,
    signal: init.signal as AbortSignal,
    resolve: (body, status = 200) => res(new Response(JSON.stringify(body), { status })),
    reject: rej,
  });
}));

const group = (id: string): SearchGroup => ({
  entity: 'vehicle', label: 'Vehicles', truncated: false,
  hits: [{ entity: 'vehicle', id, primary: id, secondary: [], href: `/vehicle-history?vehicle=${id}`, match: 'exact' }],
});
const ok = (q: string, id: string) => ({ success: true, data: { q, groups: [group(id)], failed: [] } });
const qOf = (url: string) => new URL(url, 'http://x').searchParams.get('q');

let errSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  calls = [];
  vi.useFakeTimers();
  vi.stubGlobal('fetch', fetchMock);
  errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  fetchMock.mockClear();
  errSpy.mockRestore();
});

const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(RECORD_SEARCH_DEBOUNCE_MS); });
const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });

describe('useRecordSearch', () => {
  it('never fetches below 2 characters', async () => {
    const { result, rerender } = renderHook(({ q }) => useRecordSearch(q), { initialProps: { q: '' } });
    rerender({ q: 'S' });
    rerender({ q: ' S  ' });
    await settle();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.current.status).toBe('idle');
    expect(result.current.groups).toEqual([]);
  });

  it('debounces: SB, SBA, SBA1 within 250 ms → one fetch for SBA1', async () => {
    const { rerender } = renderHook(({ q }) => useRecordSearch(q), { initialProps: { q: 'SB' } });
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    rerender({ q: 'SBA' });
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    rerender({ q: 'SBA1' });
    expect(fetchMock).not.toHaveBeenCalled();
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(qOf(calls[0].url)).toBe('SBA1');
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ credentials: 'same-origin' });
  });

  it('settles groups for the normalised query', async () => {
    const { result } = renderHook(() => useRecordSearch('  sba   1 '));
    await settle();
    expect(qOf(calls[0].url)).toBe('sba 1');
    expect(result.current.status).toBe('loading');
    await act(async () => { calls[0].resolve(ok('sba 1', 'SBA1')); });
    await flush();
    expect(result.current.status).toBe('success');
    expect(result.current.settledQuery).toBe('sba 1');
    expect(result.current.groups[0].hits[0].id).toBe('SBA1');
  });

  it('a new query aborts the previous request', async () => {
    const { rerender } = renderHook(({ q }) => useRecordSearch(q), { initialProps: { q: 'SBA' } });
    await settle();
    const first = calls[0];
    rerender({ q: 'SBB' });
    expect(first.signal.aborted).toBe(true);
    await settle();
    expect(calls).toHaveLength(2);
    expect(calls[1].signal.aborted).toBe(false);
  });

  it('out of order: a late reply to #1 never overwrites #2, even when #1 ignored the abort', async () => {
    const { result, rerender } = renderHook(({ q }) => useRecordSearch(q), { initialProps: { q: 'SBA' } });
    await settle();
    rerender({ q: 'SBB' });
    await settle();
    expect(calls).toHaveLength(2);
    // #2 resolves first …
    await act(async () => { calls[1].resolve(ok('SBB', 'NEW')); });
    await flush();
    // … then #1 resolves as if the abort had no effect.
    await act(async () => { calls[0].resolve(ok('SBA', 'OLD')); });
    await flush();
    expect(result.current.settledQuery).toBe('SBB');
    expect(result.current.groups[0].hits[0].id).toBe('NEW');
  });

  it('a stale reply arriving while the next query is still debouncing is ignored', async () => {
    const { result, rerender } = renderHook(({ q }) => useRecordSearch(q), { initialProps: { q: 'SBA' } });
    await settle();
    rerender({ q: 'SBAX' });
    await act(async () => { calls[0].resolve(ok('SBA', 'OLD')); });
    await flush();
    expect(result.current.settledQuery).not.toBe('SBA');
    expect(result.current.groups).toEqual([]);
  });

  it('an AbortError never yields an error state', async () => {
    const { result, rerender } = renderHook(({ q }) => useRecordSearch(q), { initialProps: { q: 'SBA' } });
    await settle();
    rerender({ q: 'SBB' });
    await act(async () => { calls[0].reject(new DOMException('aborted', 'AbortError')); });
    await flush();
    expect(result.current.status).not.toBe('error');
    expect(errSpy).not.toHaveBeenCalled();
  });

  it('a 500 → error (logged); retry() refetches the same query', async () => {
    const { result } = renderHook(() => useRecordSearch('SBA'));
    await settle();
    await act(async () => { calls[0].resolve({ success: false, error: 'x' }, 500); });
    await flush();
    expect(result.current.status).toBe('error');
    expect(result.current.settledQuery).toBe('SBA');
    expect(errSpy).toHaveBeenCalledWith('[record-search]', 500);

    act(() => result.current.retry());
    await settle();
    expect(calls).toHaveLength(2);
    expect(qOf(calls[1].url)).toBe('SBA');
    await act(async () => { calls[1].resolve(ok('SBA', 'SBA1')); });
    await flush();
    expect(result.current.status).toBe('success');
  });

  it('a 429 (rate limited) → recoverable error state; retry() recovers', async () => {
    const { result } = renderHook(() => useRecordSearch('SBA'));
    await settle();
    await act(async () => { calls[0].resolve({ success: false, error: 'Too many searches. Try again shortly.' }, 429); });
    await flush();
    expect(result.current.status).toBe('error');
    expect(result.current.groups).toEqual([]);
    expect(errSpy).toHaveBeenCalledWith('[record-search]', 429);

    act(() => result.current.retry());
    await settle();
    expect(calls).toHaveLength(2);
    await act(async () => { calls[1].resolve(ok('SBA', 'SBA1')); });
    await flush();
    expect(result.current.status).toBe('success');
  });

  it('unmount aborts the in-flight request', async () => {
    const { unmount } = renderHook(() => useRecordSearch('SBA'));
    await settle();
    unmount();
    expect(calls[0].signal.aborted).toBe(true);
  });

  it('re-rendering without a query change never refetches', async () => {
    const { rerender } = renderHook(({ q, n }) => { void n; return useRecordSearch(q); }, { initialProps: { q: 'SBA', n: 0 } });
    await settle();
    rerender({ q: 'SBA', n: 1 });
    rerender({ q: 'SBA ', n: 2 });
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('dropping below the minimum clears the settled groups, so retyping never flashes old results', async () => {
    const { result, rerender } = renderHook(({ q }) => useRecordSearch(q), { initialProps: { q: 'SBA' } });
    await settle();
    await act(async () => { calls[0].resolve(ok('SBA', 'OLD')); });
    await flush();
    expect(result.current.status).toBe('success');
    rerender({ q: 'S' });
    rerender({ q: 'SBA' });
    // Before the new request's debounce fires: nothing settled for SBA.
    expect(result.current.status).toBe('idle');
    expect(result.current.groups).toEqual([]);
    expect(result.current.settledQuery).toBe('');
    await settle();
    expect(calls).toHaveLength(2);
  });

  it('dropping below the minimum aborts and reports idle', async () => {
    const { result, rerender } = renderHook(({ q }) => useRecordSearch(q), { initialProps: { q: 'SBA' } });
    await settle();
    rerender({ q: 'S' });
    expect(calls[0].signal.aborted).toBe(true);
    expect(result.current.status).toBe('idle');
    expect(result.current.groups).toEqual([]);
  });
});
