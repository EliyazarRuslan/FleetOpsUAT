// @vitest-environment jsdom
import { StrictMode, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { DetailingJob } from './types';
import { useAgreementLookup } from './useAgreementLookup';
import { useAgreementRefresh } from './useAgreementRefresh';

const hit = { kind: 'found', agreementNo: 'N', status: 'ACTIVE', live: true };
const answer = (data: unknown) => Response.json({ data });
const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const request = vi.fn<typeof fetch>();

function provider() {
  const client = new QueryClient();
  return function Wrapper({ children }: { children: ReactNode }) {
    return <StrictMode><QueryClientProvider client={client}>{children}</QueryClientProvider></StrictMode>;
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', request.mockReset());
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it('debounces for 200 ms, ignores an old response and fills only once per answer', async () => {
  const old = Promise.withResolvers<Response>();
  request.mockReturnValueOnce(old.promise).mockResolvedValueOnce(answer(hit));
  const set = vi.fn();
  const { result, rerender } = renderHook(plate => useAgreementLookup(plate, '', set),
    { wrapper: provider(), initialProps: 'S1' });
  await tick(200);
  expect(request).toHaveBeenCalledTimes(1);
  act(() => result.current.changePlate('S2'));
  rerender('S2');
  await tick(100);
  act(() => result.current.changePlate('S3'));
  rerender('S3');
  old.resolve(answer({ ...hit, agreementNo: 'OLD' }));
  await tick(99);
  expect(request).toHaveBeenCalledTimes(1);
  expect(set).not.toHaveBeenCalled();
  expect(result.current.match).toBeUndefined();
  await tick(100);
  expect(request).toHaveBeenCalledTimes(1);
  await tick(1);
  expect(request).toHaveBeenLastCalledWith(expect.stringContaining('plate=S3'), expect.anything());
  await tick(5);
  rerender('S3');
  expect(result.current.match).toEqual(hit);
  expect(set).toHaveBeenCalledExactlyOnceWith('N');
});

it('offers a deliberately blank saved plate without filling it, even on return or reopen', async () => {
  request.mockImplementation(async () => answer(hit));
  const set = vi.fn();
  const wrapper = provider();
  const { result, rerender, unmount } = renderHook(plate => useAgreementLookup(plate, '', set,
    { agreementSource: 'MANUAL', agreementNo: null }), { wrapper, initialProps: 'S1' });
  await tick(200);
  await tick(5);
  expect(result.current.match).toEqual(hit);
  expect(set).not.toHaveBeenCalled();
  act(() => result.current.changePlate('S2'));
  rerender('S2');
  await tick(200);
  await tick(5);
  expect(set).toHaveBeenCalledExactlyOnceWith('N');
  act(() => result.current.changePlate('S1'));
  rerender('S1');
  expect(result.current.match).toBeUndefined();
  await tick(200);
  await tick(5);
  expect(result.current.match).toEqual(hit);
  expect(set).toHaveBeenCalledTimes(1);
  unmount();
  const reopened = renderHook(() => useAgreementLookup('S1', '', set), { wrapper });
  expect(reopened.result.current.match).toBeUndefined();
  await tick(199);
  expect(set).toHaveBeenCalledTimes(1);
});

it('reports aborts without retrying and requests fresh data immediately on retry', async () => {
  request.mockRejectedValueOnce(new DOMException('Stopped', 'AbortError')).mockResolvedValueOnce(answer(hit));
  const set = vi.fn();
  const { result } = renderHook(() => useAgreementLookup('S1', '', set), { wrapper: provider() });
  await tick(200);
  await tick(10000);
  expect(result.current.match).toEqual({ kind: 'unavailable', reason: 'unreachable' });
  expect(request).toHaveBeenCalledTimes(1);
  act(() => result.current.retry());
  await tick(0);
  expect(request).toHaveBeenLastCalledWith(expect.stringContaining('fresh=1'), expect.anything());
  await tick(5);
  expect(set).toHaveBeenCalledExactlyOnceWith('N');
});

const job = { id: 'j', status: 'OPEN', agreementCheckedAt: null } as DetailingJob;

it('refreshes only once when opened stale, then allows an explicit fresh check', async () => {
  const data = { maximo: hit, agreementNo: 'N' };
  request.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(answer(data));
  const stale = { ...job, agreementCheckedAt: new Date(Date.now() - 600001).toISOString() };
  const { result, rerender } = renderHook(useAgreementRefresh, { wrapper: provider(), initialProps: stale });
  await tick(10000);
  rerender({ ...stale });
  await tick(5);
  expect(request).toHaveBeenCalledExactlyOnceWith('/api/detailing/agreement-refresh',
    expect.objectContaining({ method: 'POST', body: JSON.stringify({ id: 'j' }) }));
  await act(async () => { expect(await result.current()).toEqual(data); });
  expect(request).toHaveBeenLastCalledWith(expect.anything(),
    expect.objectContaining({ body: JSON.stringify({ id: 'j', fresh: true }) }));
});

it('skips finished, unconfigured and exactly ten-minute checks and does not age into a refresh', async () => {
  request.mockImplementation(async () => answer({ maximo: hit }));
  const { rerender } = renderHook(useAgreementRefresh, { wrapper: provider(), initialProps: { ...job, status: 'COMPLETED' } });
  rerender({ ...job, agreementLookupConfigured: false });
  const recent = { ...job, agreementCheckedAt: new Date(Date.now() - 600000).toISOString() };
  rerender(recent);
  await tick(1000);
  rerender({ ...recent });
  await tick(5);
  expect(request).not.toHaveBeenCalled();
  rerender({ ...job, id: 'next' });
  await tick(5);
  expect(request).toHaveBeenCalledTimes(1);
});

it('limits fresh retries to their plate and respects edits while the next lookup runs', async () => {
  const pending = Promise.withResolvers<Response>();
  request.mockResolvedValueOnce(answer({ kind: 'unavailable', reason: 'unreachable' }))
    .mockResolvedValueOnce(answer({ kind: 'none' })).mockReturnValueOnce(pending.promise);
  const set = vi.fn();
  const { result, rerender } = renderHook(plate => useAgreementLookup(plate, '', set),
    { wrapper: provider(), initialProps: 'S1' });
  await tick(200);
  await tick(5);
  act(() => result.current.retry());
  await tick(5);
  expect(request).toHaveBeenCalledTimes(2);
  // The saved job can change the plate without a combobox event.
  rerender('S2');
  await tick(199);
  expect(request).toHaveBeenCalledTimes(2);
  await tick(1);
  expect(request).toHaveBeenLastCalledWith('/api/detailing/agreement-lookup?plate=S2', expect.anything());
  act(() => result.current.type(''));
  pending.resolve(answer(hit));
  await tick(5);
  expect(result.current.match).toEqual(hit);
  expect(set).toHaveBeenCalledExactlyOnceWith('');
});
