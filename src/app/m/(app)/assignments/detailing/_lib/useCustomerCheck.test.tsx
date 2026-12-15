// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({ submit: vi.fn(), upload: vi.fn() }));
vi.mock('@/lib/offline/vehicleReading', () => ({ submitCustomerReadingOrQueue: m.submit }));
vi.mock('./uploadDetailingPhotos', () => ({ uploadReadingPhoto: m.upload }));
vi.mock('@/lib/mobile/client', () => ({
  getMobileToken: () => 'tok',
  MobileApiError: class MobileApiError extends Error {},
}));

import { MobileApiError } from '@/lib/mobile/client';
import { useCustomerCheck } from './useCustomerCheck';

const BASE = {
  assignmentId: 'job-1', vehicleNumber: 'GBN2441A', fuelType: 'DIESEL',
  service: { last: 79858, lastDate: '2026-03-05', next: 89858 }, jobKm: 81000,
  visitSeq: 2, readThisVisit: false, started: true, rentalLegs: [false, false, false],
  onFiled: vi.fn(),
};
const CHECK = {
  reading: { odometer: 81204, energy: 'FUEL' as const, fuelEighths: 4, batteryPct: null, photoTakenAt: null, clientReadingId: 'rd_c' },
  photo: { file: new File([], 'd.jpg'), previewUrl: 'blob:', kind: 'image' as const },
};

beforeEach(() => {
  vi.clearAllMocks();
  m.submit.mockResolvedValue('sent');
  m.upload.mockResolvedValue({ urls: ['/uploads/d.jpg'], queued: 0, rejected: [] });
});

describe('useCustomerCheck', () => {
  it('holds Collected behind the customer check when the visit Start read the replacement', async () => {
    const action = vi.fn();
    const onFiled = vi.fn();
    const { result } = renderHook(() => useCustomerCheck({ ...BASE, onFiled }));
    expect(result.current.due).toBe(true);
    act(() => result.current.guard(action)());
    expect(action).not.toHaveBeenCalled();
    expect(result.current.sheet).toMatchObject({ isOpen: true, eyebrow: 'Collected · Customer vehicle', vehicleNumber: 'GBN2441A', energy: 'FUEL', floorKm: 79858, previousKm: 81000 });
    await act(async () => result.current.sheet.onSubmit(CHECK));
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(m.submit).toHaveBeenCalledWith('job-1', 'COLLECTED', CHECK.reading, 2);
    expect(m.upload).toHaveBeenCalledWith(CHECK.photo, 'tok', 'GBN2441A', 'job-1', 'rd_c');
    expect(onFiled).toHaveBeenCalledWith(81204);
    expect(result.current.sheet.isOpen).toBe(false);
    const again = vi.fn();
    act(() => result.current.guard(again)());
    expect(again).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['this visit is already read (card or this session\'s Start)', { readThisVisit: true }],
    ['the visit has not started', { started: false }],
    ['rental leg', { rentalLegs: [true, false, false] }],
    ['no customer plate', { vehicleNumber: '' }],
    ['a movement in between (workshop to workshop, workshop to HQ)', { point: 'none' as const }],
  ])('lets the action through when %s', (_l, over) => {
    const action = vi.fn();
    const { result } = renderHook(() => useCustomerCheck({ ...BASE, ...over }));
    act(() => result.current.guard(action)());
    expect(action).toHaveBeenCalledTimes(1);
    expect(result.current.due).toBe(false);
  });

  it('a collecting visit holds Collected the same way', () => {
    const action = vi.fn();
    const { result } = renderHook(() => useCustomerCheck({ ...BASE, point: 'collection' }));
    act(() => result.current.guardCollected(action)());
    expect(action).not.toHaveBeenCalled();
    expect(result.current.sheet.isOpen).toBe(true);
  });

  describe('on the visit that hands the vehicle back', () => {
    const RETURN = { ...BASE, point: 'return' as const };

    it('Collected (the pick-up from the workshop) asks nothing', () => {
      const action = vi.fn();
      const { result } = renderHook(() => useCustomerCheck(RETURN));
      act(() => result.current.guardCollected(action)());
      expect(action).toHaveBeenCalledTimes(1);
      expect(result.current.sheet.isOpen).toBe(false);
      expect(result.current.due).toBe(true);
      expect(m.submit).not.toHaveBeenCalled();
    });

    it('Return is held behind the check, filed as the RETURN reading of this visit', async () => {
      const action = vi.fn();
      const onFiled = vi.fn();
      const { result } = renderHook(() => useCustomerCheck({ ...RETURN, onFiled }));
      act(() => result.current.guard(action)());
      expect(action).not.toHaveBeenCalled();
      expect(result.current.sheet).toMatchObject({ isOpen: true, eyebrow: 'Return · Customer vehicle', confirmLabel: 'Confirm return', previousKm: 81000 });
      await act(async () => result.current.sheet.onSubmit(CHECK));
      await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
      expect(m.submit).toHaveBeenCalledWith('job-1', 'RETURN', CHECK.reading, 2);
      expect(onFiled).toHaveBeenCalledWith(81204);
      // Submit Job after it finds the vehicle read.
      const submit = vi.fn();
      act(() => result.current.guard(submit)());
      expect(submit).toHaveBeenCalledTimes(1);
      expect(m.submit).toHaveBeenCalledTimes(1);
    });

    it('prefills Customer car · Out and waits for a photo at Return', async () => {
      const action = vi.fn();
      const marked = { odometer: 81950, energy: 'FUEL' as const, fuelEighths: 6, batteryPct: null };
      const { result } = renderHook(() => useCustomerCheck({ ...RETURN, marked }));
      act(() => result.current.guard(action)());
      expect(result.current.sheet).toMatchObject({ isOpen: true, prefill: marked });
      expect(m.submit).not.toHaveBeenCalled();
      expect(action).not.toHaveBeenCalled();
      const reading = { ...CHECK.reading, ...marked };
      await act(async () => result.current.sheet.onSubmit({ ...CHECK, reading }));
      expect(m.submit).toHaveBeenCalledWith('job-1', 'RETURN', reading, 2);
      expect(m.upload).toHaveBeenCalledWith(CHECK.photo, 'tok', 'GBN2441A', 'job-1', 'rd_c');
      expect(action).toHaveBeenCalledTimes(1);
    });
  });

  it('Not now cancels the gated action', () => {
    const action = vi.fn();
    const { result } = renderHook(() => useCustomerCheck(BASE));
    act(() => result.current.guard(action)());
    act(() => result.current.sheet.onClose());
    expect(result.current.sheet.isOpen).toBe(false);
    expect(action).not.toHaveBeenCalled();
  });

  it('a reading filed for one visit does not satisfy the next visit', async () => {
    let seq = 2;
    const { result, rerender } = renderHook(() => useCustomerCheck({ ...BASE, visitSeq: seq }));
    act(() => result.current.guard(vi.fn())());
    await act(async () => result.current.sheet.onSubmit(CHECK));
    await waitFor(() => expect(result.current.due).toBe(false));
    seq = 3;
    rerender();
    expect(result.current.due).toBe(true);
  });

  it('keeps the sheet open with the error when saving fails', async () => {
    m.submit.mockRejectedValue(new Error('boom'));
    const action = vi.fn();
    const { result } = renderHook(() => useCustomerCheck(BASE));
    act(() => result.current.guard(action)());
    await act(async () => result.current.sheet.onSubmit(CHECK));
    await waitFor(() => expect(result.current.sheet.serverError).toMatch(/Could not save/));
    expect(action).not.toHaveBeenCalled();
  });

  describe('when the marking already holds this vehicle\u2019s mileage and fuel', () => {
    const MARKED = { odometer: 147300, energy: 'FUEL' as const, fuelEighths: 5, batteryPct: null };

    it('holds Collected until the edited reading and photo are confirmed', async () => {
      const action = vi.fn();
      const { result } = renderHook(() => useCustomerCheck({ ...BASE, marked: MARKED }));
      act(() => result.current.guardCollected(action)());
      expect(result.current.sheet).toMatchObject({ isOpen: true, prefill: MARKED });
      expect(m.submit).not.toHaveBeenCalled();
      expect(m.upload).not.toHaveBeenCalled();
      expect(action).not.toHaveBeenCalled();
      await act(async () => result.current.sheet.onSubmit(CHECK));
      expect(m.submit).toHaveBeenCalledWith('job-1', 'COLLECTED', CHECK.reading, 2);
      expect(m.upload).toHaveBeenCalledWith(CHECK.photo, 'tok', 'GBN2441A', 'job-1', 'rd_c');
      expect(BASE.onFiled).toHaveBeenCalledWith(CHECK.reading.odometer);
      expect(action).toHaveBeenCalledTimes(1);
      expect(result.current.sheet.isOpen).toBe(false);
      expect(result.current.due).toBe(false);
    });

    it('uses a refreshed marking only on the next opening', () => {
      const { result, rerender } = renderHook((marked) => useCustomerCheck({ ...BASE, marked }), {
        initialProps: MARKED as typeof MARKED | null,
      });
      act(() => result.current.guard(vi.fn())());
      rerender(null);
      expect(result.current.sheet.prefill).toEqual(MARKED);
      act(() => result.current.sheet.onClose());
      act(() => result.current.guard(vi.fn())());
      expect(result.current.sheet.prefill).toBeNull();
    });

    it('repeated presses and Not now leave the check due without filing', () => {
      const action = vi.fn();
      const { result } = renderHook(() => useCustomerCheck({ ...BASE, marked: MARKED }));
      act(() => result.current.guard(action)());
      act(() => result.current.guard(action)());
      act(() => result.current.sheet.onClose());
      expect(result.current.sheet.isOpen).toBe(false);
      expect(result.current.due).toBe(true);
      expect(m.submit).not.toHaveBeenCalled();
      expect(m.upload).not.toHaveBeenCalled();
      expect(action).not.toHaveBeenCalled();
    });

    it('shows a refused mileage and lets the CCR correct it', async () => {
      m.submit.mockRejectedValue(new MobileApiError('Mileage cannot be less than the last servicing mileage (147,143 km)', 400));
      const action = vi.fn();
      const { result } = renderHook(() => useCustomerCheck({ ...BASE, marked: { ...MARKED, odometer: 14730 } }));
      await act(async () => result.current.guard(action)());
      await act(async () => result.current.sheet.onSubmit(CHECK));
      expect(result.current.sheet.isOpen).toBe(true);
      expect(result.current.sheet.serverError).toMatch(/last servicing mileage/);
      expect(action).not.toHaveBeenCalled();
      m.submit.mockResolvedValue('sent');
      await act(async () => result.current.sheet.onSubmit(CHECK));
      await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    });

    it('sends nothing when no check is due', () => {
      const action = vi.fn();
      const { result } = renderHook(() => useCustomerCheck({ ...BASE, readThisVisit: true, marked: MARKED }));
      act(() => result.current.guard(action)());
      expect(action).toHaveBeenCalledTimes(1);
      expect(m.submit).not.toHaveBeenCalled();
    });
  });
});
