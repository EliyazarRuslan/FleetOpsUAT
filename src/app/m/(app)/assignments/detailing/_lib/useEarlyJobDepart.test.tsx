// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EarlyJobView } from '@/lib/claims/earlyStart';

const m = vi.hoisted(() => ({ departOrQueue: vi.fn() }));
vi.mock('@/lib/offline/jobDepart', () => ({ departOrQueue: m.departOrQueue }));

import { useEarlyJobDepart } from './useEarlyJobDepart';

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);
const VIEW: EarlyJobView = { state: 'SCHEDULED', departedAt: null, cutoff: '08:30', opensAt: '07:00', amount: 25, capReached: false };
const sgt = (hhmm: string) => () => new Date(`2026-10-14T${hhmm}:00+08:00`);

beforeEach(() => vi.clearAllMocks());

describe('useEarlyJobDepart', () => {
  it('holds auto-start until the CCR departs, then shows the server verdict', async () => {
    m.departOrQueue.mockResolvedValue({ status: 'sent', data: { departedAt: 'T', state: 'ON_TIME', outcome: 'ON_TIME', capReached: false } });
    const { result } = renderHook(() => useEarlyJobDepart({ assignmentId: 'job-1', visitKey: '1', view: VIEW, now: sgt('08:10') }), { wrapper });
    expect(result.current.holdsStart).toBe(true);
    expect(result.current.manualStart).toBe(true);
    expect(result.current.departOpen).toBe(true);
    await act(async () => { result.current.depart(); });
    expect(m.departOrQueue).toHaveBeenCalledWith('job-1', { visitKey: '1' });
    expect(result.current.view).toMatchObject({ state: 'ON_TIME', departedAt: 'T' });
    expect(result.current.holdsStart).toBe(false);
    // Start stays a manual tap once the hold applied — no surprise sheet.
    expect(result.current.manualStart).toBe(true);
  });

  it('is closed before 07:00 and never calls the server', async () => {
    const { result } = renderHook(() => useEarlyJobDepart({ assignmentId: 'job-1', view: VIEW, now: sgt('06:59') }), { wrapper });
    expect(result.current.departOpen).toBe(false);
    await act(async () => { result.current.depart(); });
    expect(m.departOrQueue).not.toHaveBeenCalled();
  });

  it('keeps a queued tap locally, then shows the server outcome once it replays', async () => {
    m.departOrQueue.mockResolvedValue({ status: 'queued', tappedAt: 'Q' });
    const { result, rerender } = renderHook(
      ({ view }: { view: EarlyJobView }) => useEarlyJobDepart({ assignmentId: 'job-1', view, now: sgt('08:10') }),
      { wrapper, initialProps: { view: VIEW } },
    );
    await act(async () => { result.current.depart(); });
    expect(result.current).toMatchObject({ queued: true, view: { departedAt: 'Q' }, holdsStart: false });
    // The replay settled on the server clock: LATE, server time.
    rerender({ view: { ...VIEW, state: 'LATE', departedAt: 'S' } });
    expect(result.current).toMatchObject({ queued: false, view: { state: 'LATE', departedAt: 'S' } });
  });

  it('surfaces the server message', async () => {
    const { MobileApiError } = await import('@/lib/mobile/client');
    m.departOrQueue.mockRejectedValue(new MobileApiError('This visit has already started — Depart comes before Start', 409));
    const { result } = renderHook(() => useEarlyJobDepart({ assignmentId: 'job-1', view: VIEW, now: sgt('08:10') }), { wrapper });
    await act(async () => { result.current.depart(); });
    expect(result.current.error).toBe('This visit has already started — Depart comes before Start');
  });

  it('does not hold Start on untagged jobs', () => {
    const { result } = renderHook(() => useEarlyJobDepart({ assignmentId: 'job-1', view: { ...VIEW, state: 'UNTAGGED' } }), { wrapper });
    expect(result.current.holdsStart).toBe(false);
    expect(result.current.manualStart).toBe(false);
  });

  it('is inert without a view', () => {
    const { result } = renderHook(() => useEarlyJobDepart({ assignmentId: 'job-1', view: null }), { wrapper });
    expect(result.current).toMatchObject({ view: null, holdsStart: false, manualStart: false });
  });
});
