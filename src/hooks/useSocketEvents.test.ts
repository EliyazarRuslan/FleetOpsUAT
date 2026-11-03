// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createElement, type ReactNode } from 'react';
import { renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

type Handler = (payload: unknown) => void;
const handlers = new Map<string, Handler>();
const fakeSocket = {
  connected: true,
  connect: vi.fn(),
  on: vi.fn((event: string, handler: Handler) => {
    handlers.set(event, handler);
  }),
  off: vi.fn((event: string) => {
    handlers.delete(event);
  }),
};

vi.mock('socket.io-client', () => ({ io: vi.fn(() => fakeSocket) }));
vi.mock('@/components/ui/Toast', () => ({ toast: { info: vi.fn() } }));
vi.mock('@/hooks/useFreshJobs', () => ({ markFresh: vi.fn() }));

import { useSocketEvents } from './useSocketEvents';
import { getSocketStatus } from './useSocketStatus';

function renderWithClient() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const spy = vi.spyOn(queryClient, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children);
  const rendered = renderHook(() => useSocketEvents(), { wrapper });
  return { spy, rendered };
}

describe('useSocketEvents — timesheet:updated', () => {
  beforeEach(() => {
    handlers.clear();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, json: async () => ({ success: true, data: { id: 1 } }) })),
    );
  });

  it('invalidates the time record and day receipt queries on receipt', () => {
    const { spy } = renderWithClient();
    const handler = handlers.get('timesheet:updated');
    expect(handler).toBeTypeOf('function');

    spy.mockClear();
    handler?.({ email: null, month: '2026-09' });

    const keys = spy.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey));
    expect(keys).toContain(JSON.stringify(['timesheet']));
    expect(keys).toContain(JSON.stringify(['timesheet-day']));
  });

  it('unsubscribes on unmount', () => {
    const { rendered } = renderWithClient();
    rendered.unmount();
    expect(fakeSocket.off).toHaveBeenCalledWith('timesheet:updated');
    expect(handlers.has('timesheet:updated')).toBe(false);
  });
});

describe('useSocketEvents — job:updated', () => {
  beforeEach(() => {
    handlers.clear();
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ success: true, data: { id: 1 } }) })));
  });

  it('refreshes the Early jobs section and drawer', () => {
    const { spy } = renderWithClient();
    spy.mockClear();
    handlers.get('job:updated')?.({ id: 'job-1' });
    const keys = spy.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey));
    expect(keys).toContain(JSON.stringify(['early-jobs']));
    expect(keys).not.toContain(JSON.stringify(['early-starts']));
  });
});

describe('useSocketEvents — socket status on mount', () => {
  beforeEach(() => {
    handlers.clear();
    fakeSocket.connect.mockClear();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, json: async () => ({ success: true, data: { id: 1 } }) })),
    );
  });

  it('reports reconnecting when the shared socket is not connected on mount', () => {
    fakeSocket.connected = false;
    try {
      renderWithClient();
      expect(getSocketStatus()).toBe('reconnecting');
    } finally {
      fakeSocket.connected = true;
    }
  });

  it('reports connected when the shared socket is already connected on mount', () => {
    fakeSocket.connected = true;
    renderWithClient();
    expect(getSocketStatus()).toBe('connected');
  });

  it('reconnects manually after a server-initiated disconnect', () => {
    renderWithClient();
    (handlers.get('disconnect') as (reason: string) => void)('io server disconnect');
    expect(fakeSocket.connect).toHaveBeenCalledTimes(1);
    (handlers.get('disconnect') as (reason: string) => void)('transport close');
    expect(fakeSocket.connect).toHaveBeenCalledTimes(1);
  });
});
