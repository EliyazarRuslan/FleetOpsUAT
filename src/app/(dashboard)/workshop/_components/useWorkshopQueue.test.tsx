// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, renderHook, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useWorkshopQueue } from './useWorkshopQueue';
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it('loads the full list and retains a failed update for retry', async () => {
  let fail = true;
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => init?.method === 'PATCH'
    ? new Response(JSON.stringify(fail ? {error:'Not saved'} : {success:true}), {status:fail ? 500 : 200})
    : new Response(JSON.stringify({success:true,data:[{id:'a'},{id:'b'}],meta:{total:2,page:1,limit:200}})));
  vi.stubGlobal('fetch',fetchMock);
  const client = new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}});
  const wrapper = ({children}:{children:React.ReactNode}) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const {result} = renderHook(() => useWorkshopQueue('SNC'),{wrapper});
  await waitFor(() => expect(result.current.query.isSuccess).toBe(true));
  expect(fetchMock.mock.calls[0][0]).toContain('limit=200');
  expect(fetchMock.mock.calls[0][0]).toContain('q=SNC');
  expect(result.current.query.data?.jobs).toHaveLength(2);
  act(() => result.current.update.mutate({id:'job1',payload:{estimatedReadyAt:'2026-09-15T12:00:00Z'}}));
  await waitFor(() => expect(result.current.update.isError).toBe(true));
  expect(result.current.update.variables?.payload).toEqual({estimatedReadyAt:'2026-09-15T12:00:00Z'});
  fail = false;
  act(() => result.current.update.mutate(result.current.update.variables!));
  await waitFor(() => expect(result.current.update.isSuccess).toBe(true));
});
