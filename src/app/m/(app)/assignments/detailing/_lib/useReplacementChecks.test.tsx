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

import { MobileApiError } from '@/lib/mobile/client';
import { useReplacementChecks } from './useReplacementChecks';

const BASE = {
  assignmentId: 'job-1', replacementVehicle: 'GBJ5048D', replacementFuelType: 'ELECTRIC', replacementDecision: 'NEEDED',
  isRecoveryLane: false, rentalLegs: [false, false, false], isReadyReturn: false, replacementStaysOut: false,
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
    expect(action).toHaveBeenCalledWith({ replacementStaysOut: false });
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

  it('offers "stays with customer" only on the RETURN check', () => {
    const { result: ret } = renderHook(() => useReplacementChecks({ ...BASE, isReadyReturn: true }));
    expect(ret.current.sheet.onSkipReturn).toBeTypeOf('function');
    const { result: hand } = renderHook(() => useReplacementChecks(BASE));
    expect(hand.current.sheet.onSkipReturn).toBeUndefined();
  });

  it('skips the RETURN check when the card says the replacement stays with the customer this visit', () => {
    const action = vi.fn();
    const { result } = renderHook(() => useReplacementChecks({ ...BASE, isReadyReturn: true, replacementStaysOut: true }));
    act(() => result.current.guard(action)());
    expect(action).toHaveBeenCalledTimes(1);
    expect(result.current.sheet.isOpen).toBe(false);
    expect(action).toHaveBeenCalledWith({ replacementStaysOut: true });
    expect(result.current.replacementStaysOut).toBe(true);
  });

  it('declaring "stays with customer" runs the held action and keeps the gate off for this session', () => {
    const action = vi.fn();
    const { result } = renderHook(() => useReplacementChecks({ ...BASE, isReadyReturn: true }));
    act(() => result.current.guard(action)());
    expect(action).not.toHaveBeenCalled();
    expect(result.current.sheet.isOpen).toBe(true);
    expect(result.current.replacementStaysOut).toBe(false);
    act(() => result.current.declareReplacementStaysOut());
    expect(action).toHaveBeenCalledTimes(1);
    expect(m.submit).not.toHaveBeenCalled();
    expect(result.current.sheet.isOpen).toBe(false);
    expect(result.current.replacementStaysOut).toBe(true);
    // The held action learns the flag directly — its closure predates the declaration.
    expect(action).toHaveBeenCalledWith({ replacementStaysOut: true });
    const again = vi.fn();
    act(() => result.current.guard(again)());
    expect(again).toHaveBeenCalledTimes(1);
  });

  it('still asks for the HANDOVER check even when the replacement is declared to stay out', () => {
    const action = vi.fn();
    const { result } = renderHook(() => useReplacementChecks({ ...BASE, replacementStaysOut: true }));
    act(() => result.current.guard(action)());
    expect(action).not.toHaveBeenCalled();
    expect(result.current.sheet).toMatchObject({ isOpen: true, eyebrow: 'Replacement · Handover' });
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

  // Field feedback 2026-10-26: on a swap the CCR reads the replacement on
  // arrival, while still sitting in it — not at Completed Job, by which time
  // they are in the customer's car and the replacement is with the customer.
  it('offers the HANDOVER check on arrival; filing it there clears Delivered and Completed Job', async () => {
    const { result } = renderHook(() => useReplacementChecks({ ...BASE, card: { ...BASE.card, replacementReadAtStartThisVisit: true } }));
    expect(result.current.arrival.due).toBe(true);
    act(() => result.current.arrival.open());
    expect(result.current.sheet).toMatchObject({ isOpen: true, eyebrow: 'Replacement · Handover', confirmLabel: 'Confirm handover' });
    await act(async () => result.current.sheet.onSubmit(CHECK));
    await waitFor(() => expect(result.current.sheet.isOpen).toBe(false));
    expect(m.submit).toHaveBeenCalledWith('job-1', 'HANDOVER', CHECK.reading);
    expect(result.current.arrival.due).toBe(false);
    const completed = vi.fn();
    act(() => result.current.guard(completed)());
    expect(completed).toHaveBeenCalledTimes(1);
    const delivered = vi.fn();
    act(() => result.current.guardDelivery(delivered)());
    expect(delivered).toHaveBeenCalledTimes(1);
  });

  it('closing the arrival check without filing leaves Completed Job still asking (safety net)', () => {
    const { result } = renderHook(() => useReplacementChecks(BASE));
    act(() => result.current.arrival.open());
    act(() => result.current.sheet.onClose());
    expect(result.current.arrival.due).toBe(true);
    const completed = vi.fn();
    act(() => result.current.guard(completed)());
    expect(completed).not.toHaveBeenCalled();
    expect(result.current.sheet.isOpen).toBe(true);
  });

  it('does not offer the arrival check once a handover is on the card, on the RETURN leg, or for an untracked job', () => {
    const filed = renderHook(() => useReplacementChecks({ ...BASE, card: { ...BASE.card, replacementHandoverKm: 5000 } }));
    expect(filed.result.current.arrival.due).toBe(false);
    const returning = renderHook(() => useReplacementChecks({ ...BASE, isReadyReturn: true }));
    expect(returning.result.current.arrival.due).toBe(false);
    const recovery = renderHook(() => useReplacementChecks({ ...BASE, isRecoveryLane: true }));
    expect(recovery.result.current.arrival.due).toBe(false);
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

  describe('when the marking already holds the replacement\u2019s mileage and fuel', () => {
    const MARKED = { odometer: 5012, energy: 'EV' as const, fuelEighths: null, batteryPct: 90 };

    it('files that as the HANDOVER check at Completed Job \u2014 no sheet, no photo', async () => {
      const action = vi.fn();
      const { result } = renderHook(() => useReplacementChecks({ ...BASE, marked: MARKED }));
      await act(async () => result.current.guard(action)());
      await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
      expect(action).toHaveBeenCalledWith({ replacementStaysOut: false });
      expect(m.submit).toHaveBeenCalledWith('job-1', 'HANDOVER', { ...MARKED, clientReadingId: expect.stringMatching(/^rd_/) });
      expect(m.upload).not.toHaveBeenCalled();
      expect(result.current.sheet.isOpen).toBe(false);
      const again = vi.fn();
      act(() => result.current.guard(again)());
      expect(again).toHaveBeenCalledTimes(1);
      expect(m.submit).toHaveBeenCalledTimes(1);
    });

    it('does the same at Delivered, and no longer offers the arrival check', async () => {
      const delivered = vi.fn();
      const { result } = renderHook(() => useReplacementChecks({ ...BASE, marked: MARKED }));
      expect(result.current.arrival.due).toBe(false);
      await act(async () => result.current.guardDelivery(delivered)());
      await waitFor(() => expect(delivered).toHaveBeenCalledTimes(1));
      expect(m.submit).toHaveBeenCalledWith('job-1', 'HANDOVER', expect.objectContaining({ odometer: 5012 }));
    });

    it('files the RETURN check from the return-stage marking', async () => {
      const action = vi.fn();
      const args = { ...BASE, isReadyReturn: true, card: { ...BASE.card, replacementHandoverKm: 5000 }, marked: { ...MARKED, odometer: 5400 } };
      const { result } = renderHook(() => useReplacementChecks(args));
      await act(async () => result.current.guard(action)());
      await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
      expect(m.submit).toHaveBeenCalledWith('job-1', 'RETURN', expect.objectContaining({ odometer: 5400 }));
    });

    it('sends it once however many times the button is pressed while it is going', async () => {
      let land: (v: string) => void = () => {};
      m.submit.mockReturnValue(new Promise((resolve) => { land = resolve; }));
      const action = vi.fn();
      const { result } = renderHook(() => useReplacementChecks({ ...BASE, marked: MARKED }));
      act(() => result.current.guard(action)());
      act(() => result.current.guard(action)());
      await act(async () => land('sent'));
      await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
      expect(m.submit).toHaveBeenCalledTimes(1);
    });

    it('asks for the reading after all, with the reason, when the server refuses the marking\u2019s mileage', async () => {
      m.submit.mockRejectedValue(new MobileApiError('Mileage cannot be less than the last servicing mileage (4,000 km)', 400));
      const action = vi.fn();
      const { result } = renderHook(() => useReplacementChecks({ ...BASE, marked: { ...MARKED, odometer: 501 } }));
      await act(async () => result.current.guard(action)());
      await waitFor(() => expect(result.current.sheet.isOpen).toBe(true));
      expect(result.current.sheet.serverError).toMatch(/last servicing mileage/);
      expect(action).not.toHaveBeenCalled();
    });
  });
});
