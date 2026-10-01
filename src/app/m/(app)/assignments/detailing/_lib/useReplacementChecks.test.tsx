// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({ submit: vi.fn(), upload: vi.fn() }));
vi.mock('@/lib/offline/vehicleReading', () => ({ submitReplacementReadingOrQueue: m.submit }));
vi.mock('./uploadDetailingPhotos', () => ({ uploadReadingPhoto: m.upload }));
vi.mock('@/lib/mobile/client', () => ({
  getMobileToken: () => 'tok',
  MobileApiError: class MobileApiError extends Error {},
}));

import { useReplacementChecks } from './useReplacementChecks';

const BASE = {
  assignmentId: 'job-1', replacementVehicle: 'GBJ5048D', replacementFuelType: 'ELECTRIC', replacementDecision: 'NEEDED',
  isRecoveryLane: false, rentalLegs: [false, false, false], isReadyReturn: false,
  card: { replacementHandoverKm: null, replacementReturnDone: false, replacementLastServicingMileage: 4000 },
};
const CHECK = {
  reading: { odometer: 5012, energy: 'EV' as const, batteryPct: 90, fuelEighths: null, photoTakenAt: null, clientReadingId: 'rd_1' },
  photo: { file: new File([], 'd.jpg'), previewUrl: 'blob:', kind: 'image' as const },
};

beforeEach(() => {
  vi.clearAllMocks();
  m.submit.mockResolvedValue('sent');
  m.upload.mockResolvedValue({ urls: ['/uploads/d.jpg'], queued: 0, rejected: [] });
});

describe('useReplacementChecks', () => {
  it('holds Completed Job behind a HANDOVER check, then runs it once filed', async () => {
    const action = vi.fn();
    const { result } = renderHook(() => useReplacementChecks(BASE));
    act(() => result.current.guard(action)());
    expect(action).not.toHaveBeenCalled();
    expect(result.current.sheet).toMatchObject({ isOpen: true, eyebrow: 'Replacement · Handover', energy: 'EV', floorKm: 4000, confirmLabel: 'Confirm handover' });
    await act(async () => result.current.sheet.onSubmit(CHECK));
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(m.submit).toHaveBeenCalledWith('job-1', 'HANDOVER', CHECK.reading);
    expect(m.upload).toHaveBeenCalledWith(CHECK.photo, 'tok', 'GBJ5048D', 'job-1', 'rd_1');
    expect(result.current.sheet.isOpen).toBe(false);
    // Filed — the next guarded action passes straight through.
    const again = vi.fn();
    act(() => result.current.guard(again)());
    expect(again).toHaveBeenCalledTimes(1);
  });

  it('asks for RETURN on the Ready To Return leg, floored at the handover reading', () => {
    const { result } = renderHook(() => useReplacementChecks({ ...BASE, isReadyReturn: true, card: { ...BASE.card, replacementHandoverKm: 5012 } }));
    act(() => result.current.guard(vi.fn())());
    expect(result.current.sheet).toMatchObject({ eyebrow: 'Replacement · Return', floorKm: 5012, floorLabel: 'the handover reading', previousKm: 5012 });
  });

  it.each([
    ['no replacement plate', { replacementVehicle: '' }],
    ['replacement not needed', { replacementDecision: 'NONE' }],
    ['recovery lane', { isRecoveryLane: true }],
    ['rental leg', { rentalLegs: [false, true, false] }],
    ['handover already filed', { card: { ...BASE.card, replacementHandoverKm: 5012 } }],
  ])('lets the action through when %s', (_label, over) => {
    const action = vi.fn();
    const { result } = renderHook(() => useReplacementChecks({ ...BASE, ...over }));
    act(() => result.current.guard(action)());
    expect(action).toHaveBeenCalledTimes(1);
    expect(result.current.sheet.isOpen).toBe(false);
  });

  it('Delivered asks for the HANDOVER check when the replacement was not read at Start', () => {
    const action = vi.fn();
    const { result } = renderHook(() => useReplacementChecks(BASE));
    act(() => result.current.guardDelivery(action)());
    expect(action).not.toHaveBeenCalled();
    expect(result.current.sheet).toMatchObject({ isOpen: true, eyebrow: 'Replacement · Handover' });
  });

  it('Delivered passes straight through when this visit\'s Start read the replacement', () => {
    const action = vi.fn();
    const { result } = renderHook(() => useReplacementChecks({ ...BASE, card: { ...BASE.card, replacementReadAtStartThisVisit: true } }));
    act(() => result.current.guardDelivery(action)());
    expect(action).toHaveBeenCalledTimes(1);
    expect(result.current.sheet.isOpen).toBe(false);
  });

  it('keeps the sheet open with the error when saving fails', async () => {
    m.submit.mockRejectedValue(new Error('boom'));
    const action = vi.fn();
    const { result } = renderHook(() => useReplacementChecks(BASE));
    act(() => result.current.guard(action)());
    await act(async () => result.current.sheet.onSubmit(CHECK));
    await waitFor(() => expect(result.current.sheet.serverError).toMatch(/Could not save/));
    expect(action).not.toHaveBeenCalled();
  });
});
