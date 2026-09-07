/** @vitest-environment jsdom */
// src/app/m/(app)/voucher-forms/_components/useVoucherDraft.test.tsx
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MobileApiError } from '@/lib/mobile/client';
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
    voucherType: 'swop-commercial',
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
    id: 'voucher:7:draft',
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
      'voucher-draft:7',
      expect.stringContaining('"mileage":"1000"'),
    );
    expect(submitOrQueueMock).toHaveBeenCalledWith({
      id: 'voucher:7:draft',
      url: '/api/mobile/voucher-forms/7',
      method: 'PATCH',
      body: { formData: { mileage: '1000' } },
      kind: 'voucher-draft',
    });
    expect(result.current.savedFlash).toBe(true);
    expect(result.current.savedOffline).toBe(false);
    expect(removeItemMock).toHaveBeenCalledWith('voucher-draft:7');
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
      expect.objectContaining({ body: { formData: { mileage: '2000' } } }),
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

  it('sets saveError on a 409 (no longer DRAFT) and stops further autosaves', async () => {
    submitOrQueueMock.mockRejectedValueOnce(new MobileApiError('Voucher already signed', 409));
    const { result } = renderVoucherDraft(makeForm(), '7');

    act(() => {
      result.current.handleChange('mileage', '3000');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_WAIT_MS);
    });

    expect(result.current.saveError).toBe('Voucher already signed');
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

  it('locks the editor, clears the local mirror, and invalidates the voucher query on a live 409 (C2a)', async () => {
    submitOrQueueMock.mockRejectedValueOnce(new MobileApiError('Voucher already signed', 409));
    const { result, invalidateSpy } = renderVoucherDraft(makeForm(), '7');

    act(() => {
      result.current.handleChange('mileage', '5000');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_WAIT_MS);
    });

    expect(result.current.locked).toBe(true);
    expect(result.current.isDraft).toBe(false);
    expect(removeItemMock).toHaveBeenCalledWith('voucher-draft:7');
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['mobile-voucher-form', '7'] });
  });

  it('resyncs formData and clears the lock once the invalidated query refetches with a new status/updatedAt', async () => {
    submitOrQueueMock.mockRejectedValueOnce(new MobileApiError('Voucher already signed', 409));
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
      'voucher-draft:7',
      expect.stringContaining('"mileage":"typed-then-left"'),
    );
    expect(submitOrQueueMock).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'voucher:7:draft',
        url: '/api/mobile/voucher-forms/7',
        method: 'PATCH',
        body: { formData: { mileage: 'typed-then-left' } },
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
