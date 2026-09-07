/** @vitest-environment jsdom */
// src/app/m/(app)/voucher-forms/_components/useVoucherDraft.test.tsx
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MobileApiError } from '@/lib/mobile/client';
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
    const { result } = renderHook(() => useVoucherDraft(makeForm(), '7'));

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
    const { result } = renderHook(() => useVoucherDraft(makeForm(), '7'));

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

  it('sets savedOffline (not savedFlash-only) when the write is queued instead of sent', async () => {
    submitOrQueueMock.mockResolvedValue({ status: 'queued' });
    const { result } = renderHook(() => useVoucherDraft(makeForm(), '7'));

    act(() => {
      result.current.handleChange('mileage', '2000');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_WAIT_MS);
    });

    expect(result.current.savedOffline).toBe(true);
    expect(result.current.savedFlash).toBe(true);
    expect(removeItemMock).not.toHaveBeenCalled();
  });

  it('sets saveError on a 409 (no longer DRAFT) and stops further autosaves', async () => {
    submitOrQueueMock.mockRejectedValueOnce(new MobileApiError('Voucher already signed', 409));
    const { result } = renderHook(() => useVoucherDraft(makeForm(), '7'));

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

  it('prefers a newer local draft still queued for sync over the server copy on seed', async () => {
    getItemMock.mockResolvedValue(
      JSON.stringify({ formData: { mileage: 'local-9000' }, savedAt: Date.parse('2026-01-02T00:00:00.000Z') }),
    );
    listQueuedMock.mockResolvedValue([
      { id: 'voucher:7:draft', url: '/api/mobile/voucher-forms/7', method: 'PATCH', body: {}, kind: 'voucher-draft', createdAt: 1 },
    ]);

    const { result } = renderHook(() => useVoucherDraft(makeForm({ formData: { mileage: 'server' } }), '7'));
    await flushMicrotasks();

    expect(result.current.formData).toEqual({ mileage: 'local-9000' });
    expect(result.current.savedOffline).toBe(true);
  });

  it('keeps the server copy when the local mirror predates the voucher (older than createdAt)', async () => {
    getItemMock.mockResolvedValue(
      JSON.stringify({ formData: { mileage: 'stale' }, savedAt: Date.parse('2025-01-01T00:00:00.000Z') }),
    );
    listQueuedMock.mockResolvedValue([
      { id: 'voucher:7:draft', url: '/api/mobile/voucher-forms/7', method: 'PATCH', body: {}, kind: 'voucher-draft', createdAt: 1 },
    ]);

    const { result } = renderHook(() => useVoucherDraft(makeForm({ formData: { mileage: 'server' } }), '7'));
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

    const { result } = renderHook(() => useVoucherDraft(makeForm({ formData: { mileage: 'server' } }), '7'));
    await flushMicrotasks();

    expect(listQueuedMock).toHaveBeenCalled();
    expect(result.current.formData).toEqual({ mileage: 'server' });
  });

  it('does not autosave when the voucher is not DRAFT', async () => {
    const { result } = renderHook(() => useVoucherDraft(makeForm({ status: 'SIGNED' }), '7'));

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
