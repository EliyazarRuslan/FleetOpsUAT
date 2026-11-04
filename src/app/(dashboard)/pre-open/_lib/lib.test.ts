// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ACTION_CATEGORIES, ACTION_SOURCES, ACTION_STATUSES, CHECK_STATUSES } from '@/lib/preopen/types';
import {
  activeWorkshopJobId, activeWorkshopRowVersion, detailKey, errorCode, isConflict, LIST_KEY, listUrl, pdfHref, PreopenApiError,
  useActionMutations, useCheckDetail, useCheckList, useLogVoucher, useQcMutations, useVehicleStatusConfirm, useWorkshopSend,
} from './api';
import {
  ACTION_STATUS_LABEL, ACTION_STATUS_TONE, CATEGORY_LABEL, SOURCE_LABEL, STATUS_LABEL, STATUS_TONE,
} from './format';
import { pageHref, PREOPEN_TABS, stateFromParams, tabItemsOf } from './urlState';

const ID = '1b4e28ba-2fa1-41d2-883f-0016d3cca427';
const ACTION_ID = '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b';
const RV = '0x00000000000007D1';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('urlState', () => {
  it('has the three tabs', () => {
    expect(PREOPEN_TABS).toEqual(['prep', 'qc', 'all']);
  });

  it('falls back to prep, page 1 and no check', () => {
    expect(stateFromParams(new URLSearchParams('tab=bogus&page=abc&check=nope'))).toEqual({
      tab: 'prep', page: 1, check: null, q: '', status: null,
    });
    expect(stateFromParams(new URLSearchParams(''))).toMatchObject({ tab: 'prep', page: 1, check: null });
  });

  it('page must be an integer ≥ 1', () => {
    for (const bad of ['0', '-1', '1.5', 'x', '']) {
      expect(stateFromParams(new URLSearchParams({ page: bad })).page).toBe(1);
    }
    expect(stateFromParams(new URLSearchParams({ page: '3' })).page).toBe(3);
  });

  it('check must be a UUID', () => {
    expect(stateFromParams(new URLSearchParams({ check: ID })).check).toBe(ID);
    expect(stateFromParams(new URLSearchParams({ check: `${ID}x` })).check).toBeNull();
  });

  it('keeps a known status on the All tab only; trims and caps the search', () => {
    expect(stateFromParams(new URLSearchParams({ tab: 'all', status: 'QC_PASSED' })).status).toBe('QC_PASSED');
    expect(stateFromParams(new URLSearchParams({ tab: 'all', status: 'BOGUS' })).status).toBeNull();
    expect(stateFromParams(new URLSearchParams({ tab: 'prep', status: 'QC_PASSED' })).status).toBeNull();
    expect(stateFromParams(new URLSearchParams({ q: '  SBA1234A ' })).q).toBe('SBA1234A');
    expect(stateFromParams(new URLSearchParams({ q: 'x'.repeat(80) })).q).toHaveLength(50);
  });

  it('pageHref drops defaults', () => {
    expect(pageHref({ tab: 'prep', page: 1, check: null, q: '', status: null })).toBe('/pre-open');
    expect(pageHref({ tab: 'qc', page: 2, check: ID, q: 'SBA', status: null }))
      .toBe(`/pre-open?tab=qc&page=2&q=SBA&check=${ID}`);
    expect(pageHref({ tab: 'all', page: 1, check: null, q: '', status: 'LAPSED' })).toBe('/pre-open?tab=all&status=LAPSED');
    expect(pageHref({ tab: 'prep', page: 1, check: null, q: '', status: 'LAPSED' })).toBe('/pre-open');
  });

  it('round-trips through the URL', () => {
    const s = { tab: 'all' as const, page: 4, check: ID, q: 'POC-2026', status: 'CONSUMED' as const };
    expect(stateFromParams(new URL(pageHref(s), 'http://x').searchParams)).toEqual(s);
  });

  it('tab items carry the badge counts; QC stays visible to viewers', () => {
    const counts = { prep: 3, qc: 1 };
    expect(tabItemsOf(counts, { view: true, qcSign: false })).toEqual([
      { id: 'prep', label: 'Prep', count: 3, countTone: 'warning' },
      { id: 'qc', label: 'QC', count: 1, countTone: 'warning' },
      { id: 'all', label: 'All' },
    ]);
    expect(tabItemsOf(undefined, { view: false, qcSign: true }).map((t) => t.id)).toEqual(['prep', 'qc', 'all']);
    expect(tabItemsOf(undefined, { view: false, qcSign: false }).map((t) => t.id)).toEqual(['prep', 'all']);
    expect(tabItemsOf(undefined, { view: true, qcSign: true })[0].count).toBeUndefined();
  });
});

describe('format', () => {
  it('every check status has a label and a tone', () => {
    for (const s of CHECK_STATUSES) {
      expect(STATUS_LABEL[s]).toBeTruthy();
      expect(STATUS_TONE[s]).toBeTruthy();
    }
  });

  it('every action status, source and category has a label', () => {
    for (const s of ACTION_STATUSES) {
      expect(ACTION_STATUS_LABEL[s]).toBeTruthy();
      expect(ACTION_STATUS_TONE[s]).toBeTruthy();
    }
    for (const s of ACTION_SOURCES) expect(SOURCE_LABEL[s]).toBeTruthy();
    for (const c of ACTION_CATEGORIES) expect(CATEGORY_LABEL[c]).toBeTruthy();
  });
});

// ---------------------------------------------------------------- api

const VIEW = { id: ID, rowVersion: RV, ref: 'POC-2026-00001', status: 'IN_PREP' };
const NEXT = { ...VIEW, rowVersion: '0x00000000000007D2' };

type Call = { url: string; method: string; body: unknown };

function stubFetch(answer: (call: Call) => { status?: number; body: unknown }) {
  const calls: Call[] = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const call = { url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : null };
    calls.push(call);
    const out = answer(call);
    return new Response(JSON.stringify(out.body), { status: out.status ?? 200 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return calls;
}

function harness() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const setQueryData = vi.spyOn(client, 'setQueryData');
  const invalidateQueries = vi.spyOn(client, 'invalidateQueries');
  const wrapper = ({ children }: { children: React.ReactNode }) => React.createElement(QueryClientProvider, { client }, children);
  return { client, setQueryData, invalidateQueries, wrapper };
}

describe('api', () => {
  it('list URL binds tab, status (All only), q and page beyond the first', () => {
    expect(listUrl({ tab: 'prep', page: 1, q: '', status: null })).toBe('/api/pre-open?tab=prep');
    expect(listUrl({ tab: 'all', page: 2, q: 'SBA 1', status: 'LAPSED' })).toBe('/api/pre-open?tab=all&status=LAPSED&q=SBA+1&page=2');
    expect(listUrl({ tab: 'qc', page: 1, q: '', status: 'LAPSED' })).toBe('/api/pre-open?tab=qc');
    expect(pdfHref(ID)).toBe(`/api/pre-open/${ID}/pdf`);
  });

  it('loads the list and one check', async () => {
    const calls = stubFetch((c) => ({ body: { success: true, data: c.url.startsWith('/api/pre-open?') ? { rows: [], total: 0 } : VIEW } }));
    const { wrapper } = harness();
    const list = renderHook(() => useCheckList({ tab: 'qc', page: 1, q: '', status: null }), { wrapper });
    const detail = renderHook(() => useCheckDetail(ID), { wrapper });
    await waitFor(() => expect(list.result.current.isSuccess && detail.result.current.isSuccess).toBe(true));
    expect(calls.map((c) => c.url).sort()).toEqual([`/api/pre-open/${ID}`, '/api/pre-open?tab=qc']);
    expect(detail.result.current.data).toEqual(VIEW);
  });

  it('does not fetch a check when none is open', () => {
    const calls = stubFetch(() => ({ body: { success: true, data: VIEW } }));
    const { wrapper } = harness();
    const detail = renderHook(() => useCheckDetail(null), { wrapper });
    expect(detail.result.current.fetchStatus).toBe('idle');
    expect(calls).toHaveLength(0);
  });

  const expectSettled = (h: ReturnType<typeof harness>, view: unknown) => {
    expect(h.setQueryData).toHaveBeenCalledWith(detailKey(ID), view);
    expect(h.invalidateQueries).toHaveBeenCalledWith({ queryKey: [LIST_KEY] });
  };

  it('action add + op send the rowVersion and settle the cache', async () => {
    const calls = stubFetch(() => ({ body: { success: true, data: NEXT } }));
    const h = harness();
    const { result } = renderHook(() => useActionMutations(VIEW), { wrapper: h.wrapper });
    act(() => result.current.add.mutate({ category: 'KIT', label: 'Warning triangle' }));
    await waitFor(() => expect(result.current.add.isSuccess).toBe(true));
    expect(calls[0]).toEqual({
      url: `/api/pre-open/${ID}/actions`, method: 'POST', body: { rowVersion: RV, category: 'KIT', label: 'Warning triangle' },
    });
    expectSettled(h, NEXT);
    act(() => result.current.op.mutate({ actionId: ACTION_ID, op: 'done', note: 'Replaced' }));
    await waitFor(() => expect(result.current.op.isSuccess).toBe(true));
    expect(calls[1]).toEqual({
      url: `/api/pre-open/${ID}/actions/${ACTION_ID}`, method: 'PATCH', body: { rowVersion: RV, op: 'done', note: 'Replaced' },
    });
    act(() => result.current.op.mutate({ actionId: ACTION_ID, op: 'verify' }));
    await waitFor(() => expect(calls).toHaveLength(3));
    expect(calls[2].body).toEqual({ rowVersion: RV, op: 'verify' });
  });

  it('QC pass + fail settle the cache', async () => {
    const calls = stubFetch(() => ({ body: { success: true, data: NEXT } }));
    const h = harness();
    const { result } = renderHook(() => useQcMutations(VIEW), { wrapper: h.wrapper });
    act(() => result.current.pass.mutate());
    await waitFor(() => expect(result.current.pass.isSuccess).toBe(true));
    expect(calls[0]).toEqual({ url: `/api/pre-open/${ID}/qc`, method: 'POST', body: { rowVersion: RV, outcome: 'PASS' } });
    expectSettled(h, NEXT);
    const failBody = { note: 'Mat still dirty', actions: [{ category: 'INTERIOR' as const, label: 'Shampoo mats' }] };
    act(() => result.current.fail.mutate(failBody));
    await waitFor(() => expect(result.current.fail.isSuccess).toBe(true));
    expect(calls[1].body).toEqual({ rowVersion: RV, outcome: 'FAIL', ...failBody });
  });

  it('workshop send settles with the returned check', async () => {
    const sent = { check: NEXT, workshopJobId: 'WJ-1', vendor: null };
    const calls = stubFetch(() => ({ status: 201, body: { success: true, data: sent } }));
    const h = harness();
    const { result } = renderHook(() => useWorkshopSend(VIEW), { wrapper: h.wrapper });
    act(() => result.current.mutate({ actionIds: [ACTION_ID], workshopName: ' Ah Seng Motor ', vendorId: '' }));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(calls[0]).toEqual({
      url: `/api/pre-open/${ID}/workshop`, method: 'POST',
      body: { rowVersion: RV, actionIds: [ACTION_ID], workshopName: 'Ah Seng Motor' },
    });
    expect(result.current.data).toEqual(sent);
    expectSettled(h, NEXT);
  });

  it('vehicle status confirm settles the cache', async () => {
    const calls = stubFetch(() => ({ body: { success: true, data: NEXT } }));
    const h = harness();
    const { result } = renderHook(() => useVehicleStatusConfirm(VIEW), { wrapper: h.wrapper });
    act(() => result.current.mutate('Pending QC'));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(calls[0]).toEqual({ url: `/api/pre-open/${ID}/vehicle-status`, method: 'POST', body: { rowVersion: RV, status: 'Pending QC' } });
    expectSettled(h, NEXT);
  });

  it('logging an unlogged voucher refreshes the lists', async () => {
    const calls = stubFetch(() => ({ status: 201, body: { success: true, data: { created: true, checkId: ID, ref: 'POC-2026-00002' } } }));
    const h = harness();
    const { result } = renderHook(() => useLogVoucher(), { wrapper: h.wrapper });
    act(() => result.current.mutate(42));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(calls[0]).toEqual({ url: '/api/pre-open', method: 'POST', body: { voucherId: 42 } });
    expect(h.invalidateQueries).toHaveBeenCalledWith({ queryKey: [LIST_KEY] });
  });

  it('errors carry status, code and the active workshop job; SELF_VERIFY is not a conflict', async () => {
    stubFetch(() => ({ status: 409, body: { success: false, error: 'Busy elsewhere', code: 'WORKSHOP_ACTIVE', workshopJobId: 'WJ-9' } }));
    const h = harness();
    const { result } = renderHook(() => useWorkshopSend(VIEW), { wrapper: h.wrapper });
    act(() => result.current.mutate({ actionIds: [ACTION_ID], workshopName: 'X' }));
    await waitFor(() => expect(result.current.isError).toBe(true));
    const err = result.current.error;
    expect(err).toBeInstanceOf(PreopenApiError);
    expect(err?.message).toBe('Busy elsewhere');
    expect(errorCode(err)).toBe('WORKSHOP_ACTIVE');
    expect(activeWorkshopJobId(err)).toBe('WJ-9');
    expect(isConflict(err)).toBe(false);
    expect(h.setQueryData).not.toHaveBeenCalled();

    expect(isConflict(new PreopenApiError('x', 409, 'CONFLICT'))).toBe(true);
    expect(isConflict(new PreopenApiError('x', 409, 'BAD_STATUS'))).toBe(true);
    expect(isConflict(new PreopenApiError('x', 409, 'SELF_VERIFY'))).toBe(false);
    expect(isConflict(new PreopenApiError('x', 400, 'CONFLICT'))).toBe(false);
    expect(activeWorkshopJobId(new PreopenApiError('x', 409, 'CONFLICT', { workshopJobId: 'WJ-1' }))).toBeNull();
    expect(activeWorkshopRowVersion(err)).toBeNull();
    expect(activeWorkshopRowVersion(new PreopenApiError('x', 409, 'WORKSHOP_ACTIVE', { workshopJobId: 'WJ-1', rowVersion: '0x00000000000009A1' }))).toBe('0x00000000000009A1');
    expect(activeWorkshopRowVersion(new PreopenApiError('x', 409, 'CONFLICT', { rowVersion: '0x00000000000009A1' }))).toBeNull();
    expect(errorCode(new Error('x'))).toBeNull();
  });

  it('a non-JSON failure falls back to the generic message', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>', { status: 500 })));
    const h = harness();
    const { result } = renderHook(() => useQcMutations(VIEW), { wrapper: h.wrapper });
    act(() => result.current.pass.mutate());
    await waitFor(() => expect(result.current.pass.isError).toBe(true));
    expect(result.current.pass.error?.message).toBe("Couldn't sign the QC off (500)");
  });
});
