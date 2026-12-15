/** @vitest-environment jsdom */
// src/app/m/(app)/voucher-forms/_components/useVoucherDraft.test.tsx
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { QueuedItem } from '@/lib/offline/queue';
import type { VehicleVoucherForm } from '@/lib/vehicleVouchers/types';

vi.mock('@/lib/offline/submitOrQueue', () => ({
  submitOrQueue: vi.fn(),
}));
vi.mock('@/lib/offline/queue', () => ({
  listQueued: vi.fn(),
}));
vi.mock('@/lib/offline/idbStorage', () => ({
  idbStorage: {
    getItem: vi.fn(),
    setItem: vi.fn(),
    removeItem: vi.fn(),
  },
}));

import { submitOrQueue } from '@/lib/offline/submitOrQueue';
import { listQueued } from '@/lib/offline/queue';
import { idbStorage } from '@/lib/offline/idbStorage';
import { useVoucherDraft } from './useVoucherDraft';

/** Comfortably past the hook's 800ms debounce. */
const AUTOSAVE_WAIT_MS = 850;

/**
 * `@testing-library/react`'s `waitFor` polls via a real `setTimeout`, which
 * never fires under `vi.useFakeTimers()`. `advanceTimersByTimeAsync` both
 * advances fake time AND drains the microtask queue between ticks, so it
 * flushes any pending promise chain (mount effects included) without a real
 * timer at all.
 */
async function flushMicrotasks(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

const submitOrQueueMock = vi.mocked(submitOrQueue);
const listQueuedMock = vi.mocked(listQueued);
const getItemMock = vi.mocked(idbStorage.getItem);
const setItemMock = vi.mocked(idbStorage.setItem);
const removeItemMock = vi.mocked(idbStorage.removeItem);

function makeForm(overrides: Partial<VehicleVoucherForm> = {}): VehicleVoucherForm {
  return {
    id: 7,
    voucherNo: 'VF-000007',
    voucherType: 'exchange-commercial',
    status: 'DRAFT',
    jobId: null,
    vehicleNumber: 'SKA1234A',
    company: null,
    formData: {},
    signatures: [],
    pdfUrl: null,
    createdByName: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: null,
    signedAt: null,
    ...overrides,
  } as VehicleVoucherForm;
}

function queueItem(overrides: Partial<QueuedItem> = {}): QueuedItem {
  return {
    id: 'unowned:voucher:7:draft',
    url: '/api/mobile/voucher-forms/7',
    method: 'PATCH',
    body: {},
    kind: 'voucher-draft',
    createdAt: 1,
    ...overrides,
  } as QueuedItem;
}

/** Every render needs a real QueryClient — the hook calls `useQueryClient()` to invalidate on a 409. */
function renderVoucherDraft(form: VehicleVoucherForm | undefined, voucherId: string) {
  const queryClient = new QueryClient();
  const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const utils = renderHook(() => useVoucherDraft(form, voucherId), { wrapper });
  return { ...utils, invalidateSpy };
}

beforeEach(() => {
  vi.useFakeTimers();
  submitOrQueueMock.mockReset().mockResolvedValue({ status: 'sent', data: makeForm() });
  listQueuedMock.mockReset().mockResolvedValue([]);
  getItemMock.mockReset().mockResolvedValue(null);
  setItemMock.mockReset().mockResolvedValue(undefined);
  removeItemMock.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('useVoucherDraft — autosave through the offline queue', () => {
  it('handleChanges applies a multi-key patch in one update and one debounced save', async () => {
    const { result } = renderVoucherDraft(makeForm(), '7');

    act(() => {
      result.current.handleChanges({ 'open.wiper': 'OK', 'open.lamp': 'OK', 'open.tyre': 'Yes' });
    });
    expect(result.current.formData).toMatchObject({ 'open.wiper': 'OK', 'open.lamp': 'OK', 'open.tyre': 'Yes' });
    expect(submitOrQueueMock).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_WAIT_MS);
    });

    expect(submitOrQueueMock).toHaveBeenCalledTimes(1);
    expect(submitOrQueueMock).toHaveBeenCalledWith(
      expect.objectContaining({ body: { formData: expect.objectContaining({ 'open.wiper': 'OK', 'open.lamp': 'OK', 'open.tyre': 'Yes' }), mode: 'autosave' } }),
    );
  });

  it('debounces edits 800ms then submits through submitOrQueue and mirrors the draft locally', async () => {
    const { result } = renderVoucherDraft(makeForm(), '7');

    act(() => {
      result.current.handleChange('mileage', '1000');
    });
    expect(submitOrQueueMock).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_WAIT_MS);
    });

    expect(setItemMock).toHaveBeenCalledWith(
      'unowned:voucher-draft:7',
      expect.stringContaining('"mileage":"1000"'),
    );
    expect(submitOrQueueMock).toHaveBeenCalledWith({
      id: 'unowned:voucher:7:draft',
      url: '/api/mobile/voucher-forms/7',
      method: 'PATCH',
      body: { formData: { mileage: '1000' }, mode: 'autosave' },
      kind: 'voucher-draft',
      conflictOn409: true,
      keepPosition: true,
    });
    expect(result.current.savedFlash).toBe(true);
    expect(result.current.savedOffline).toBe(false);
    expect(removeItemMock).toHaveBeenCalledWith('unowned:voucher-draft:7');
  });

  it('coalesces rapid edits into a single autosave (last write wins)', async () => {
    const { result } = renderVoucherDraft(makeForm(), '7');

    act(() => {
      result.current.handleChange('mileage', '1000');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    act(() => {
      result.current.handleChange('mileage', '2000');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_WAIT_MS);
    });

    expect(submitOrQueueMock).toHaveBeenCalledTimes(1);
    expect(submitOrQueueMock).toHaveBeenCalledWith(
      expect.objectContaining({ body: { formData: { mileage: '2000' }, mode: 'autosave' } }),
    );
  });

  it('sets savedOffline — not savedFlash — when the write is queued instead of sent (mutually exclusive)', async () => {
    submitOrQueueMock.mockResolvedValue({ status: 'queued' });
    const { result } = renderVoucherDraft(makeForm(), '7');

    act(() => {
      result.current.handleChange('mileage', '2000');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_WAIT_MS);
    });

    expect(result.current.savedOffline).toBe(true);
    expect(result.current.savedFlash).toBe(false);
    expect(removeItemMock).not.toHaveBeenCalled();
  });

  it('clears both savedFlash and savedOffline on the very next keystroke (I6)', async () => {
    const { result } = renderVoucherDraft(makeForm(), '7');

    act(() => {
      result.current.handleChange('mileage', '1000');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_WAIT_MS);
    });
    expect(result.current.savedFlash).toBe(true);

    act(() => {
      result.current.handleChange('mileage', '1001');
    });
    expect(result.current.savedFlash).toBe(false);
    expect(result.current.savedOffline).toBe(false);
  });

  it('passes conflictOn409 so a live 409 resolves as a conflict instead of throwing', async () => {
    const { result } = renderVoucherDraft(makeForm(), '7');

    act(() => {
      result.current.handleChange('mileage', '1000');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_WAIT_MS);
    });

    expect(submitOrQueueMock).toHaveBeenCalledWith(expect.objectContaining({ conflictOn409: true }));
  });

  it('sets saveError on a conflict (no longer DRAFT) and stops further autosaves', async () => {
    submitOrQueueMock.mockResolvedValueOnce({ status: 'conflict' });
    const { result } = renderVoucherDraft(makeForm(), '7');

    act(() => {
      result.current.handleChange('mileage', '3000');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_WAIT_MS);
    });

    expect(result.current.saveError).toBe('This voucher changed elsewhere and is no longer editable.');
    expect(submitOrQueueMock).toHaveBeenCalledTimes(1);

    // Further edits still update the visible form but must not trigger another save.
    act(() => {
      result.current.handleChange('mileage', '4000');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_WAIT_MS);
    });
    expect(submitOrQueueMock).toHaveBeenCalledTimes(1);
    expect(result.current.formData).toEqual({ mileage: '4000' });
  });

  it('locks the editor, clears the local mirror, and invalidates the voucher query on a live conflict (C2a)', async () => {
    submitOrQueueMock.mockResolvedValueOnce({ status: 'conflict' });
    const { result, invalidateSpy } = renderVoucherDraft(makeForm(), '7');

    act(() => {
      result.current.handleChange('mileage', '5000');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_WAIT_MS);
    });

    expect(result.current.locked).toBe(true);
    expect(result.current.isDraft).toBe(false);
    expect(removeItemMock).toHaveBeenCalledWith('unowned:voucher-draft:7');
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['mobile-voucher-form', '7'] });
  });

  it('does not PATCH a debounce scheduled before a lock, once locked (lockedRef guards a stale closure)', async () => {
    let resolveFirstSubmit!: (value: { status: 'conflict' }) => void;
    submitOrQueueMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFirstSubmit = resolve;
        }),
    );

    const { result } = renderVoucherDraft(makeForm(), '7');

    act(() => {
      result.current.handleChange('mileage', 'a');
    });
    await act(async () => {
      // Fires the first debounce; save() is now in flight, awaiting submitOrQueue.
      await vi.advanceTimersByTimeAsync(AUTOSAVE_WAIT_MS);
    });
    expect(submitOrQueueMock).toHaveBeenCalledTimes(1);

    // "b" schedules a second debounce while the first save is still in
    // flight and `locked` is still false — this timer's closure is the one
    // that would go stale once the lock lands.
    act(() => {
      result.current.handleChange('mileage', 'b');
    });

    // The first save now resolves as a conflict, locking the editor.
    await act(async () => {
      resolveFirstSubmit({ status: 'conflict' });
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.locked).toBe(true);

    // The second (stale) debounce now fires.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_WAIT_MS);
    });

    // Only the first save ever reached submitOrQueue — lockedRef stopped the second.
    expect(submitOrQueueMock).toHaveBeenCalledTimes(1);
  });

  it('resyncs formData and clears the lock once the invalidated query refetches with a new status/updatedAt', async () => {
    submitOrQueueMock.mockResolvedValueOnce({ status: 'conflict' });
    const queryClient = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const { result, rerender } = renderHook(
      ({ form, voucherId }: { form: VehicleVoucherForm; voucherId: string }) => useVoucherDraft(form, voucherId),
      { wrapper, initialProps: { form: makeForm(), voucherId: '7' } },
    );

    act(() => {
      result.current.handleChange('mileage', '5000');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_WAIT_MS);
    });
    expect(result.current.locked).toBe(true);

    // The invalidated query refetches: same id, but status/updatedAt/formData
    // now reflect what actually happened server-side (signed elsewhere).
    const refetched = makeForm({
      status: 'SIGNED',
      updatedAt: '2026-02-01T00:00:00.000Z',
      formData: { mileage: 'final-server-value' },
    });
    rerender({ form: refetched, voucherId: '7' });

    expect(result.current.locked).toBe(false);
    expect(result.current.isDraft).toBe(false);
    expect(result.current.formData).toEqual({ mileage: 'final-server-value' });
  });

  it('writes a sent outcome straight into the React Query cache so seedKey tracks local saves', async () => {
    const queryClient = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const sentForm = makeForm({ formData: { mileage: '1000' }, updatedAt: '2026-04-01T00:00:00.000Z' });
    submitOrQueueMock.mockResolvedValueOnce({ status: 'sent', data: sentForm });

    const { result } = renderHook(() => useVoucherDraft(makeForm(), '7'), { wrapper });

    act(() => {
      result.current.handleChange('mileage', '1000');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_WAIT_MS);
    });

    expect(queryClient.getQueryData(['mobile-voucher-form', '7'])).toEqual(sentForm);
  });

  it('does not revert an in-progress edit when a same-voucher refetch lands mid-typing (window-focus revalidation)', async () => {
    const queryClient = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const { result, rerender } = renderHook(
      ({ form, voucherId }: { form: VehicleVoucherForm; voucherId: string }) => useVoucherDraft(form, voucherId),
      { wrapper, initialProps: { form: makeForm(), voucherId: '7' } },
    );

    // First edit: "a" saves successfully.
    act(() => {
      result.current.handleChange('mileage', 'a');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_WAIT_MS);
    });
    expect(result.current.savedFlash).toBe(true);

    // Second edit: "ab" is still mid-debounce when the refetch lands.
    act(() => {
      result.current.handleChange('mileage', 'ab');
    });

    // A background refetch (window focus, or the page's explicit refetch())
    // returns the FIRST save's snapshot — same id, a real updatedAt bump —
    // but it does not know about "ab" yet.
    const refetched = makeForm({ formData: { mileage: 'a' }, updatedAt: '2026-03-01T00:00:00.000Z' });
    rerender({ form: refetched, voucherId: '7' });

    expect(result.current.formData).toEqual({ mileage: 'ab' });

    // The still-pending debounce for "ab" fires normally afterward.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_WAIT_MS);
    });
    expect(submitOrQueueMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ body: { formData: { mileage: 'ab' }, mode: 'autosave' } }),
    );
  });

  it('does not clear hasPendingEdit or write a stale cache entry when a newer edit is already outstanding when the earlier save lands (CRITICAL)', async () => {
    const queryClient = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    let resolveFirstSubmit!: (value: { status: 'sent'; data: VehicleVoucherForm }) => void;
    submitOrQueueMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFirstSubmit = resolve;
        }),
    );

    const { result, rerender } = renderHook(
      ({ form, voucherId }: { form: VehicleVoucherForm; voucherId: string }) => useVoucherDraft(form, voucherId),
      { wrapper, initialProps: { form: makeForm(), voucherId: '7' } },
    );

    // "a" fires its debounce; save() is now in flight, awaiting submitOrQueue.
    act(() => {
      result.current.handleChange('mileage', 'a');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_WAIT_MS);
    });
    expect(submitOrQueueMock).toHaveBeenCalledTimes(1);

    // "b" is typed while save(a) is still in flight — a second debounce arms
    // (pendingRef/saveTimer are both set again).
    act(() => {
      result.current.handleChange('mileage', 'b');
    });

    // save(a) now resolves 'sent' while "b" is still outstanding.
    const sentForm = makeForm({ formData: { mileage: 'a' }, updatedAt: '2026-05-01T00:00:00.000Z' });
    await act(async () => {
      resolveFirstSubmit({ status: 'sent', data: sentForm });
      await vi.advanceTimersByTimeAsync(0);
    });

    // A refetch brings back exactly the "a" snapshot the app just learned
    // about (e.g. the queryClient notifying page.tsx, which re-renders with
    // the fresh `form`) — seedKey changes since `updatedAt` moved.
    rerender({ form: sentForm, voucherId: '7' });

    // "b" must survive: hasPendingEdit must NOT have been cleared by the
    // earlier save while it was still outstanding.
    expect(result.current.formData).toEqual({ mileage: 'b' });

    // The second debounce (for "b") still fires and PATCHes normally.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_WAIT_MS);
    });
    expect(submitOrQueueMock).toHaveBeenCalledTimes(2);
    expect(submitOrQueueMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ body: { formData: { mileage: 'b' }, mode: 'autosave' } }),
    );
  });

  it('(slow link) save(a) resolving after save(b) already started must not write stale data or clear hasPendingEdit (saveGenerationRef)', async () => {
    const queryClient = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const setQueryDataSpy = vi.spyOn(queryClient, 'setQueryData');

    let resolveA!: (value: { status: 'sent'; data: VehicleVoucherForm }) => void;
    let resolveB!: (value: { status: 'sent'; data: VehicleVoucherForm }) => void;
    submitOrQueueMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveA = resolve;
        }),
    );
    submitOrQueueMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveB = resolve;
        }),
    );

    const { result } = renderHook(() => useVoucherDraft(makeForm(), '7'), { wrapper });

    // "a" fires its debounce; save(a) is now in flight (first controllable promise).
    act(() => {
      result.current.handleChange('mileage', 'a');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_WAIT_MS);
    });
    expect(submitOrQueueMock).toHaveBeenCalledTimes(1);

    // "b" is typed AND its own debounce fires too — save(b) starts (nulling
    // pendingRef/saveTimer at ITS OWN top) while save(a) is STILL unresolved.
    // On a slow link this is exactly the ordering pendingRef/saveTimer alone
    // cannot distinguish from "nothing newer outstanding".
    act(() => {
      result.current.handleChange('mileage', 'b');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_WAIT_MS);
    });
    expect(submitOrQueueMock).toHaveBeenCalledTimes(2);

    // save(a) resolves first — pendingRef/saveTimer are BOTH null right now
    // (save(b) already nulled them), so only the generation check can still
    // tell this response is the stale one.
    await act(async () => {
      resolveA({
        status: 'sent',
        data: makeForm({ formData: { mileage: 'a' }, updatedAt: '2026-06-01T00:00:00.000Z' }),
      });
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(result.current.formData).toEqual({ mileage: 'b' });
    expect(setQueryDataSpy).not.toHaveBeenCalled();

    // save(b) resolves — it IS still the latest generation, so it writes through normally.
    const finalForm = makeForm({ formData: { mileage: 'b' }, updatedAt: '2026-06-02T00:00:00.000Z' });
    await act(async () => {
      resolveB({ status: 'sent', data: finalForm });
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(setQueryDataSpy).toHaveBeenCalledWith(['mobile-voucher-form', '7'], finalForm);
    expect(result.current.savedFlash).toBe(true);
  });

  it('a stale queued outcome does not leave savedOffline stuck after a later save lands sent', async () => {
    let resolveA!: (value: { status: 'queued' }) => void;
    let resolveB!: (value: { status: 'sent'; data: VehicleVoucherForm }) => void;
    submitOrQueueMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveA = resolve;
        }),
    );
    submitOrQueueMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveB = resolve;
        }),
    );

    const { result } = renderVoucherDraft(makeForm(), '7');

    // "a" fires its debounce; save(a) is now in flight (first controllable promise).
    act(() => {
      result.current.handleChange('mileage', 'a');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_WAIT_MS);
    });
    expect(submitOrQueueMock).toHaveBeenCalledTimes(1);

    // "b" is typed and its own debounce fires too — save(b) starts (bumping
    // the generation) while save(a) is still unresolved.
    act(() => {
      result.current.handleChange('mileage', 'b');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_WAIT_MS);
    });
    expect(submitOrQueueMock).toHaveBeenCalledTimes(2);

    // save(a) resolves 'queued' — stale by the time it lands (save(b) is now
    // the latest generation), so it must not flip savedOffline on save(b)'s
    // behalf either.
    await act(async () => {
      resolveA({ status: 'queued' });
      await vi.advanceTimersByTimeAsync(0);
    });

    // save(b) resolves 'sent' — the live confirmation for the latest edit
    // must leave the UI showing a normal save, not "Saved on phone".
    const finalForm = makeForm({ formData: { mileage: 'b' }, updatedAt: '2026-07-01T00:00:00.000Z' });
    await act(async () => {
      resolveB({ status: 'sent', data: finalForm });
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(result.current.savedOffline).toBe(false);
    expect(result.current.savedFlash).toBe(true);
  });

  it('prefers a newer local draft still queued for sync over the server copy on seed', async () => {
    getItemMock.mockResolvedValue(
      JSON.stringify({ formData: { mileage: 'local-9000' }, savedAt: Date.parse('2026-01-02T00:00:00.000Z') }),
    );
    listQueuedMock.mockResolvedValue([queueItem()]);

    const { result } = renderVoucherDraft(makeForm({ formData: { mileage: 'server' } }), '7');
    await flushMicrotasks();

    expect(result.current.formData).toEqual({ mileage: 'local-9000' });
    expect(result.current.savedOffline).toBe(true);
  });

  it('keeps the server copy when the local mirror predates the voucher (older than createdAt, no updatedAt yet)', async () => {
    getItemMock.mockResolvedValue(
      JSON.stringify({ formData: { mileage: 'stale' }, savedAt: Date.parse('2025-01-01T00:00:00.000Z') }),
    );
    listQueuedMock.mockResolvedValue([queueItem()]);

    const { result } = renderVoucherDraft(makeForm({ formData: { mileage: 'server' } }), '7');
    await flushMicrotasks();

    // Short-circuits before even checking the queue — a stale local draft
    // never needs the extra round-trip.
    expect(listQueuedMock).not.toHaveBeenCalled();
    expect(result.current.formData).toEqual({ mileage: 'server' });
  });

  it('keeps the server copy when the local mirror is newer but no longer queued (already synced)', async () => {
    getItemMock.mockResolvedValue(
      JSON.stringify({ formData: { mileage: 'orphaned' }, savedAt: Date.parse('2026-01-02T00:00:00.000Z') }),
    );
    listQueuedMock.mockResolvedValue([]);

    const { result } = renderVoucherDraft(makeForm({ formData: { mileage: 'server' } }), '7');
    await flushMicrotasks();

    expect(listQueuedMock).toHaveBeenCalled();
    expect(result.current.formData).toEqual({ mileage: 'server' });
  });

  it('(I3) ignores a set-aside (failed) queue item — it is not "still queued"', async () => {
    getItemMock.mockResolvedValue(
      JSON.stringify({ formData: { mileage: 'never-syncing' }, savedAt: Date.parse('2026-01-02T00:00:00.000Z') }),
    );
    listQueuedMock.mockResolvedValue([queueItem({ failed: true })]);

    const { result } = renderVoucherDraft(makeForm({ formData: { mileage: 'server' } }), '7');
    await flushMicrotasks();

    expect(result.current.formData).toEqual({ mileage: 'server' });
    expect(result.current.savedOffline).toBe(false);
  });

  it('(I4) freshness gate compares against updatedAt, not just createdAt, once the voucher has been patched before', async () => {
    // Mirror is newer than createdAt but OLDER than the voucher's updatedAt
    // (some other write landed after this stale local save) — must not adopt.
    getItemMock.mockResolvedValue(
      JSON.stringify({ formData: { mileage: 'stale-vs-updatedAt' }, savedAt: Date.parse('2026-01-05T00:00:00.000Z') }),
    );
    listQueuedMock.mockResolvedValue([queueItem()]);

    const { result } = renderVoucherDraft(
      makeForm({ formData: { mileage: 'server' }, updatedAt: '2026-01-10T00:00:00.000Z' }),
      '7',
    );
    await flushMicrotasks();

    expect(result.current.formData).toEqual({ mileage: 'server' });
  });

  it('(I4) adopts a mirror newer than updatedAt', async () => {
    getItemMock.mockResolvedValue(
      JSON.stringify({ formData: { mileage: 'newer-than-updatedAt' }, savedAt: Date.parse('2026-01-15T00:00:00.000Z') }),
    );
    listQueuedMock.mockResolvedValue([queueItem()]);

    const { result } = renderVoucherDraft(
      makeForm({ formData: { mileage: 'server' }, updatedAt: '2026-01-10T00:00:00.000Z' }),
      '7',
    );
    await flushMicrotasks();

    expect(result.current.formData).toEqual({ mileage: 'newer-than-updatedAt' });
  });

  it('(C1) a keystroke before the async seed check resolves wins — the resolved mirror never clobbers it', async () => {
    let resolveGetItem!: (value: string | null) => void;
    getItemMock.mockReturnValue(
      new Promise((resolve) => {
        resolveGetItem = resolve;
      }),
    );
    listQueuedMock.mockResolvedValue([queueItem()]);

    const { result } = renderVoucherDraft(makeForm({ formData: { mileage: 'server' } }), '7');

    // The runner types while the seed's IndexedDB read is still in flight.
    act(() => {
      result.current.handleChange('mileage', 'typed-by-runner');
    });

    // Now the stale read resolves with a mirror that WOULD win on timestamp alone.
    await act(async () => {
      resolveGetItem(
        JSON.stringify({ formData: { mileage: 'from-mirror' }, savedAt: Date.parse('2026-06-01T00:00:00.000Z') }),
      );
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(result.current.formData).toEqual({ mileage: 'typed-by-runner' });
    // The dirty guard trips before the queue even needs checking.
    expect(listQueuedMock).not.toHaveBeenCalled();
  });

  it('(C1, second checkpoint) a keystroke after listQueued resolves but before adoption also wins', async () => {
    getItemMock.mockResolvedValue(
      JSON.stringify({ formData: { mileage: 'from-mirror' }, savedAt: Date.parse('2026-06-01T00:00:00.000Z') }),
    );
    let resolveListQueued!: (items: QueuedItem[]) => void;
    listQueuedMock.mockReturnValue(
      new Promise((resolve) => {
        resolveListQueued = resolve;
      }),
    );

    const { result } = renderVoucherDraft(makeForm({ formData: { mileage: 'server' } }), '7');

    // Let the mirror read resolve and the seed check reach the listQueued() await.
    await flushMicrotasks();
    expect(listQueuedMock).toHaveBeenCalled();

    // Type now — the queue check is still pending.
    act(() => {
      result.current.handleChange('mileage', 'typed-during-queue-check');
    });

    await act(async () => {
      resolveListQueued([queueItem()]);
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(result.current.formData).toEqual({ mileage: 'typed-during-queue-check' });
  });

  it('flushes a still-debounced edit on unmount so a keystroke made just before navigating away is not lost', async () => {
    const { result, unmount } = renderVoucherDraft(makeForm(), '7');

    act(() => {
      result.current.handleChange('mileage', 'typed-then-left');
    });
    // Still well inside the 800ms debounce window — nothing sent yet.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(submitOrQueueMock).not.toHaveBeenCalled();

    unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(setItemMock).toHaveBeenCalledWith(
      'unowned:voucher-draft:7',
      expect.stringContaining('"mileage":"typed-then-left"'),
    );
    expect(submitOrQueueMock).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'unowned:voucher:7:draft',
        url: '/api/mobile/voucher-forms/7',
        method: 'PATCH',
        body: { formData: { mileage: 'typed-then-left' }, mode: 'autosave' },
        kind: 'voucher-draft',
      }),
    );
  });

  it('does not double-flush on unmount when the debounce already fired normally', async () => {
    const { result, unmount } = renderVoucherDraft(makeForm(), '7');

    act(() => {
      result.current.handleChange('mileage', 'already-saved');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_WAIT_MS);
    });
    expect(submitOrQueueMock).toHaveBeenCalledTimes(1);

    unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(submitOrQueueMock).toHaveBeenCalledTimes(1);
  });

  it('does not autosave when the voucher is not DRAFT', async () => {
    const { result } = renderVoucherDraft(makeForm({ status: 'SIGNED' }), '7');

    act(() => {
      result.current.handleChange('mileage', '1000');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_WAIT_MS);
    });

    expect(submitOrQueueMock).not.toHaveBeenCalled();
    expect(result.current.isDraft).toBe(false);
  });
});

describe('useVoucherDraft — flushNow (save before sign)', () => {
  it('saves a pending edit immediately, without waiting for the debounce, and resolves', async () => {
    const { result } = renderVoucherDraft(makeForm(), '7');
    act(() => {
      result.current.handleChange('mileage', '1000');
    });
    expect(submitOrQueueMock).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.flushNow();
    });
    expect(submitOrQueueMock).toHaveBeenCalledTimes(1);
    expect(submitOrQueueMock).toHaveBeenCalledWith(expect.objectContaining({ body: { formData: { mileage: '1000' }, mode: 'autosave' } }));

    // The cancelled debounce does not send it a second time.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_WAIT_MS);
    });
    expect(submitOrQueueMock).toHaveBeenCalledTimes(1);
  });

  it('resolves at once when nothing is waiting to be saved', async () => {
    const { result } = renderVoucherDraft(makeForm(), '7');
    await act(async () => {
      await result.current.flushNow();
    });
    expect(submitOrQueueMock).not.toHaveBeenCalled();
  });

  it('never throws into the sign flow: a failing save resolves and surfaces as saveError', async () => {
    submitOrQueueMock.mockRejectedValue(new Error('boom'));
    const { result } = renderVoucherDraft(makeForm(), '7');
    act(() => {
      result.current.handleChange('mileage', '1000');
    });
    await act(async () => {
      await expect(result.current.flushNow()).resolves.toBeUndefined();
    });
    expect(result.current.saveError).toBe('Could not save your changes.');
  });

  it('waits for a save already in flight', async () => {
    let release: (v: { status: 'sent'; data: VehicleVoucherForm }) => void = () => undefined;
    submitOrQueueMock.mockImplementation(() => new Promise((resolve) => { release = resolve; }));
    const { result } = renderVoucherDraft(makeForm(), '7');
    act(() => {
      result.current.handleChange('mileage', '1000');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_WAIT_MS);
    });
    let done = false;
    const flushed = result.current.flushNow().then(() => { done = true; });
    await flushMicrotasks();
    expect(done).toBe(false);
    await act(async () => {
      release({ status: 'sent', data: makeForm() });
      await flushed;
    });
    expect(done).toBe(true);
  });
});

it('adopts the agreement returned by autosave through the voucher query', async () => {
  const client = new QueryClient();
  const key = ['mobile-voucher-form', '7'];
  client.setQueryData(key, makeForm());
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => {
    const { data } = useQuery<VehicleVoucherForm>({ queryKey: key, enabled: false });
    return useVoucherDraft(data, '7');
  }, { wrapper });
  const formData = { 'details.agreementNo': 'A', 'details.userName': 'Tan' };
  submitOrQueueMock.mockResolvedValueOnce({ status: 'sent', data: makeForm({ formData, updatedAt: '2026-01-02T00:00:00Z' }) });
  act(() => result.current.handleChange('details.userName', 'Tan'));
  await act(async () => { await vi.advanceTimersByTimeAsync(AUTOSAVE_WAIT_MS); });
  await flushMicrotasks();
  expect(result.current.formData).toMatchObject(formData);
});
