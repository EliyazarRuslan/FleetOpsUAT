/** @vitest-environment jsdom */
// Per-leg locks (Task 1.7): the autosave strips signed legs' keys, locked
// values come from the server, and a SECTION_LOCKED 409 keeps the editor open.
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VehicleVoucherForm } from '@/lib/vehicleVouchers/types';

vi.mock('@/lib/offline/submitOrQueue', () => ({ submitOrQueue: vi.fn() }));
vi.mock('@/lib/offline/queue', () => ({ listQueued: vi.fn() }));
vi.mock('@/lib/offline/idbStorage', () => ({
  idbStorage: { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() },
}));

import { submitOrQueue } from '@/lib/offline/submitOrQueue';
import { listQueued } from '@/lib/offline/queue';
import { idbStorage } from '@/lib/offline/idbStorage';
import { useVoucherDraft } from './useVoucherDraft';
import { SECTION_LOCKED_SAVE_ERROR, draftPayload } from './voucherDraftLocks';

const AUTOSAVE_WAIT_MS = 850;
const submitOrQueueMock = vi.mocked(submitOrQueue);

function makeForm(overrides: Partial<VehicleVoucherForm> = {}): VehicleVoucherForm {
  return {
    id: 7, voucherNo: 'VF-000007', voucherType: 'ccr-st-rental-commercial', status: 'DRAFT', jobId: null,
    vehicleNumber: 'SKA1234A', company: null, formData: {}, signatures: [], pdfUrl: null, createdByName: null,
    createdAt: '2026-01-01T00:00:00.000Z', updatedAt: null, signedAt: null, ...overrides,
  } as VehicleVoucherForm;
}

const LOCKED = makeForm({
  formData: { 'open.mileageOut': 1200, 'open.hirer': 'Tan', 'close.mileageIn': null },
  sectionLocks: { open: '2026-10-21T01:00:00.000Z' },
});

function render(form: VehicleVoucherForm) {
  const queryClient = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return { queryClient, ...renderHook(() => useVoucherDraft(form, '7'), { wrapper }) };
}

const bodies = () => submitOrQueueMock.mock.calls.map(([input]) => (input.body as { formData: Record<string, unknown> }).formData);

beforeEach(() => {
  vi.useFakeTimers();
  submitOrQueueMock.mockReset().mockResolvedValue({ status: 'sent', data: LOCKED });
  vi.mocked(listQueued).mockReset().mockResolvedValue([]);
  vi.mocked(idbStorage.getItem).mockReset().mockResolvedValue(null);
  vi.mocked(idbStorage.setItem).mockReset().mockResolvedValue(undefined);
  vi.mocked(idbStorage.removeItem).mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('draftPayload', () => {
  it('strips every key of a locked leg (incl. .detail), keeps the rest', () => {
    expect(draftPayload({ 'open.a': 1, 'open.b.detail': 'x', 'close.a': 2 }, { open: 't' })).toEqual({ formData: { 'close.a': 2 } });
    expect(draftPayload({ 'open.a': 1 }, undefined)).toEqual({ formData: { 'open.a': 1 } });
  });
});

describe('useVoucherDraft — locked legs', () => {
  it('autosave never sends a locked leg’s keys', async () => {
    const { result } = render(LOCKED);
    act(() => result.current.handleChange('close.mileageIn', 1500));
    await act(async () => { await vi.advanceTimersByTimeAsync(AUTOSAVE_WAIT_MS); });
    expect(bodies()).toEqual([{ 'close.mileageIn': 1500 }]);
  });

  it('locked keys always show the server’s values', () => {
    const { result } = render(LOCKED);
    act(() => result.current.handleChange('open.mileageOut', 9999));
    expect(result.current.formData['open.mileageOut']).toBe(1200);
  });

  it('SECTION_LOCKED 409: explains, keeps the editor open, refetches and retries once with the new locks stripped', async () => {
    const unlocked = makeForm({ formData: { 'open.mileageOut': 1200 } });
    submitOrQueueMock
      .mockResolvedValueOnce({ status: 'conflict', code: 'SECTION_LOCKED' })
      .mockResolvedValueOnce({ status: 'sent', data: LOCKED });
    const { result, queryClient } = render(unlocked);
    // The refetch the hook triggers brings back the record with Open now locked.
    vi.spyOn(queryClient, 'invalidateQueries').mockImplementation(async () => {
      queryClient.setQueryData(['mobile-voucher-form', '7'], LOCKED);
    });

    act(() => result.current.handleChanges({ 'open.mileageOut': 1300, 'close.mileageIn': 1500 }));
    await act(async () => { await vi.advanceTimersByTimeAsync(AUTOSAVE_WAIT_MS); });

    expect(bodies()).toEqual([
      { 'open.mileageOut': 1300, 'close.mileageIn': 1500 },
      { 'close.mileageIn': 1500 },
    ]);
    expect(result.current.saveError).toBe(SECTION_LOCKED_SAVE_ERROR);
    expect(result.current.locked).toBe(false);
    expect(result.current.isDraft).toBe(true);
  });

  it('a second SECTION_LOCKED does not loop', async () => {
    submitOrQueueMock.mockResolvedValue({ status: 'conflict', code: 'SECTION_LOCKED' });
    const { result, queryClient } = render(makeForm());
    vi.spyOn(queryClient, 'invalidateQueries').mockImplementation(async () => {
      queryClient.setQueryData(['mobile-voucher-form', '7'], makeForm());
    });
    act(() => result.current.handleChange('open.a', 1));
    await act(async () => { await vi.advanceTimersByTimeAsync(AUTOSAVE_WAIT_MS); });
    expect(submitOrQueueMock).toHaveBeenCalledTimes(2);
    expect(result.current.saveError).toBe(SECTION_LOCKED_SAVE_ERROR);
  });
});
