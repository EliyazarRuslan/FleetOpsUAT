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
const toastMock = vi.hoisted(() => Object.assign(vi.fn(), { info: vi.fn() }));
vi.mock('@/components/ui/Toast', () => ({ toast: toastMock }));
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
    expect(keys).toContain(JSON.stringify(['back-to-back']));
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

describe('useSocketEvents — workshop:ready-return', () => {
  const payload = { detailingJobId: 'dj-1', vehicleNumber: 'SGP1234A', vendorName: 'ABC Motor' };
  const me = (roles: string[]) =>
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ success: true, data: { id: 1, roles } }) })));

  beforeEach(() => {
    handlers.clear();
    toastMock.mockClear();
  });

  it('toasts Traffic with a link to the job and refreshes the lanes', async () => {
    me(['traffic_controller']);
    const { spy } = renderWithClient();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    // The effect re-subscribes once roles arrive.
    await vi.waitFor(() => {
      handlers.get('workshop:ready-return')?.(payload);
      expect(toastMock).toHaveBeenCalledWith(
        'SGP1234A ready for collection at ABC Motor', 'info', 8000, { label: 'View', href: '/command-center?job=dj-1' },
      );
    });
    const keys = spy.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey));
    expect(keys).toContain(JSON.stringify(['command-center']));
  });

  it('no toast for other roles', async () => {
    me(['cce']);
    renderWithClient();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    handlers.get('workshop:ready-return')?.(payload);
    expect(toastMock).not.toHaveBeenCalled();
  });

  it('unsubscribes on unmount', () => {
    me([]);
    const { rendered } = renderWithClient();
    rendered.unmount();
    expect(fakeSocket.off).toHaveBeenCalledWith('workshop:ready-return');
  });
});

describe('useSocketEvents — backToBack:created', () => {
  beforeEach(() => {
    handlers.clear();
    toastMock.mockClear();
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ success: true, data: { id: 1 } }) })));
  });

  it('toasts the office with the exact copy and refreshes the chip and board', () => {
    const { spy } = renderWithClient();
    spy.mockClear();
    handlers.get('backToBack:created')?.({
      id: 77, sourceJobId: 'job-r', bJobId: 'job-b', company: 'Acme Pte Ltd', customerVehicle: 'SNB1234A',
      plannedVehicle: 'SKA5678B', actualVehicle: 'SKC9012C', reason: 'CUSTOMER_REQUEST', reasonLine: 'Customer request',
    });
    expect(toastMock).toHaveBeenCalledWith(
      'Back-To-Back at Acme Pte Ltd: SNB1234A returned, SKC9012C collected instead of SKA5678B. Reason: Customer request. Replacement SKA5678B needs rescheduling.',
      'warning',
      10000,
      { label: 'View', href: '/command-center?job=job-r' },
    );
    const keys = spy.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey));
    expect(keys).toContain(JSON.stringify(['back-to-back']));
    expect(keys).toContain(JSON.stringify(['detailing']));
  });

  it('unsubscribes on unmount', () => {
    const { rendered } = renderWithClient();
    rendered.unmount();
    expect(fakeSocket.off).toHaveBeenCalledWith('backToBack:created');
  });
});
