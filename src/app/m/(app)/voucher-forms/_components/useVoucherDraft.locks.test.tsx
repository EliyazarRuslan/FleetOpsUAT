/** @vitest-environment jsdom */
// Per-leg locks (Task 1.7): the autosave strips signed legs' keys, locked
// values come from the server, and dropped changes to a signed leg are surfaced.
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
import { DROPPED_SECTIONS_NOTICE, draftPayload, splitSaveResponse } from './voucherDraftLocks';

const AUTOSAVE_WAIT_MS = 850;
const submitOrQueueMock = vi.mocked(submitOrQueue);

function makeForm(overrides: Partial<VehicleVoucherForm> = {}): VehicleVoucherForm {
  return {
    id: 7, voucherNo: 'VF-000007', voucherType: 'rental-st-commercial', status: 'DRAFT', jobId: null,
    vehicleNumber: 'SKA1234A', company: null, formData: {}, signatures: [], pdfUrl: null, createdByName: null,
    createdAt: '2026-01-01T00:00:00.000Z', updatedAt: null, signedAt: null, ...overrides,
  } as VehicleVoucherForm;
}

const LOCKED = makeForm({
  formData: { 'open.remoteKeySet': 'Qty 2', 'open.staff': 'Tan', 'close.remoteKeySet': null },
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
    expect(draftPayload({ 'open.a': 1, 'open.b.detail': 'x', 'close.a': 2 }, { open: 't' })).toEqual({ formData: { 'close.a': 2 }, mode: 'autosave' });
    expect(draftPayload({ 'open.a': 1 }, undefined)).toEqual({ formData: { 'open.a': 1 }, mode: 'autosave' });
  });

  it('splitSaveResponse separates droppedSections from the voucher', () => {
    expect(splitSaveResponse({ ...LOCKED, droppedSections: ['open', 3] } as never)).toEqual({ form: LOCKED, droppedSections: ['open'] });
    expect(splitSaveResponse(LOCKED).droppedSections).toEqual([]);
  });
});

describe('useVoucherDraft — locked legs', () => {
  it('autosave never sends a locked leg’s keys', async () => {
    const { result } = render(LOCKED);
    act(() => result.current.handleChange('close.remoteKeySet', 'Qty 1'));
    await act(async () => { await vi.advanceTimersByTimeAsync(AUTOSAVE_WAIT_MS); });
    expect(bodies()).toEqual([{ 'close.remoteKeySet': 'Qty 1' }]);
  });

  it('locked keys always show the server’s values', () => {
    const { result } = render(LOCKED);
    act(() => result.current.handleChange('open.remoteKeySet', 'Missing'));
    expect(result.current.formData['open.remoteKeySet']).toBe('Qty 2');
  });

  it('a save whose signed-leg changes the server dropped shows the notice and caches only the voucher', async () => {
    submitOrQueueMock.mockResolvedValueOnce({ status: 'sent', data: { ...LOCKED, droppedSections: ['open'] } as VehicleVoucherForm });
    const { result, queryClient } = render(makeForm());
    act(() => result.current.handleChange('close.remoteKeySet', 'Qty 1'));
    await act(async () => { await vi.advanceTimersByTimeAsync(AUTOSAVE_WAIT_MS); });
    expect(result.current.saveNotice).toBe(DROPPED_SECTIONS_NOTICE);
    expect(result.current.locked).toBe(false);
    expect(queryClient.getQueryData(['mobile-voucher-form', '7'])).not.toHaveProperty('droppedSections');
    act(() => result.current.dismissNotice());
    expect(result.current.saveNotice).toBe('');
  });

  it('no notice when nothing was dropped', async () => {
    const { result } = render(LOCKED);
    act(() => result.current.handleChange('close.remoteKeySet', 'Qty 1'));
    await act(async () => { await vi.advanceTimersByTimeAsync(AUTOSAVE_WAIT_MS); });
    expect(result.current.saveNotice).toBe('');
  });
});
