/** @vitest-environment jsdom */
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { VendorApiError } from './client';
import { useVendorMutation } from './useVendorMutation';

function wrapper({ children }: { children: React.ReactNode }) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function setup(outcomes: Array<'ok' | 'fail'>, retry: number | false = false) {
  const keys: string[] = [];
  const mutationFn = vi.fn(async (_vars: { n: number }, ctx: { idempotencyKey: string }) => {
    keys.push(ctx.idempotencyKey);
    if (outcomes.shift() === 'fail') throw new VendorApiError(0, 'offline');
    return 'done';
  });
  const hook = renderHook(() => useVendorMutation({ mutationFn, retry, retryDelay: 0 }), { wrapper });
  return { hook, keys, mutationFn };
}

describe('useVendorMutation', () => {
  it('reuses the key when the same intent is retried after a failure', async () => {
    const { hook, keys } = setup(['fail', 'ok']);
    await act(async () => { await hook.result.current.mutateAsync({ n: 1 }).catch(() => undefined); });
    await act(async () => { await hook.result.current.mutateAsync({ n: 1 }); });
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
  });

  it('reuses the key across TanStack automatic retries', async () => {
    const { hook, keys } = setup(['fail', 'ok'], 1);
    act(() => hook.result.current.mutate({ n: 1 }));
    await waitFor(() => expect(hook.result.current.isSuccess).toBe(true));
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
  });

  it('mints a new key for a new intent after success', async () => {
    const { hook, keys } = setup(['ok', 'ok']);
    await act(async () => { await hook.result.current.mutateAsync({ n: 1 }); });
    await act(async () => { await hook.result.current.mutateAsync({ n: 1 }); });
    expect(keys[0]).not.toBe(keys[1]);
  });

  it('mints a new key when the variables change after a failure', async () => {
    const { hook, keys } = setup(['fail', 'ok']);
    await act(async () => { await hook.result.current.mutateAsync({ n: 1 }).catch(() => undefined); });
    await act(async () => { await hook.result.current.mutateAsync({ n: 2 }); });
    expect(keys[0]).not.toBe(keys[1]);
  });

  it('mints a new key after reset', async () => {
    const { hook, keys } = setup(['fail', 'ok']);
    await act(async () => { await hook.result.current.mutateAsync({ n: 1 }).catch(() => undefined); });
    act(() => hook.result.current.reset());
    await act(async () => { await hook.result.current.mutateAsync({ n: 1 }); });
    expect(keys[0]).not.toBe(keys[1]);
  });
});

describe('useVendorMutation offline', () => {
  function offlineSetup(outcomes: Array<'ok' | 'offline'>) {
    const keys: string[] = [];
    const onCallSuccess = vi.fn();
    const mutationFn = vi.fn(async (_vars: { n: number }, ctx: { idempotencyKey: string }) => {
      keys.push(ctx.idempotencyKey);
      if (outcomes.shift() === 'offline') throw new VendorApiError(0, 'Could not reach the server.');
      return 'done';
    });
    const hook = renderHook(() => useVendorMutation({ mutationFn }), { wrapper });
    return { hook, keys, onCallSuccess };
  }

  it('flags offline and retryLast replays the same key and per-call callbacks', async () => {
    const { hook, keys, onCallSuccess } = offlineSetup(['offline', 'ok']);
    act(() => hook.result.current.mutate({ n: 1 }, { onSuccess: onCallSuccess }));
    await waitFor(() => expect(hook.result.current.offline).toBe(true));
    act(() => hook.result.current.retryLast());
    await waitFor(() => expect(hook.result.current.isSuccess).toBe(true));
    expect(keys[1]).toBe(keys[0]);
    expect(onCallSuccess).toHaveBeenCalledTimes(1);
    expect(hook.result.current.offline).toBe(false);
  });

  it('retries once automatically when the browser comes back online', async () => {
    const { hook, keys } = offlineSetup(['offline', 'offline', 'ok']);
    act(() => hook.result.current.mutate({ n: 1 }));
    await waitFor(() => expect(hook.result.current.offline).toBe(true));
    act(() => { window.dispatchEvent(new Event('online')); });
    await waitFor(() => expect(keys).toHaveLength(2));
    await waitFor(() => expect(hook.result.current.offline).toBe(true));
    act(() => { window.dispatchEvent(new Event('online')); });
    await waitFor(() => expect(hook.result.current.isSuccess).toBe(true));
    expect(new Set(keys).size).toBe(1);
    expect(keys).toHaveLength(3);
  });

  it('does not auto-retry a failure the server answered', async () => {
    const mutationFn = vi.fn(async () => { throw new VendorApiError(409, 'Quotation changed — reload'); });
    const hook = renderHook(() => useVendorMutation({ mutationFn }), { wrapper });
    act(() => hook.result.current.mutate());
    await waitFor(() => expect(hook.result.current.isError).toBe(true));
    act(() => { window.dispatchEvent(new Event('online')); });
    expect(hook.result.current.offline).toBe(false);
    expect(mutationFn).toHaveBeenCalledTimes(1);
  });
});
