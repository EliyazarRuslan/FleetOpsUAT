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
  visitSeq: 2, readThisVisit: false, started: true, isRecoveryLane: false, rentalLegs: [false, false, false],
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
    expect(m.submit).toHaveBeenCalledWith('job-1', CHECK.reading, 2);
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
    ['recovery lane', { isRecoveryLane: true }],
    ['rental leg', { rentalLegs: [true, false, false] }],
    ['no customer plate', { vehicleNumber: '' }],
  ])('lets the action through when %s', (_l, over) => {
    const action = vi.fn();
    const { result } = renderHook(() => useCustomerCheck({ ...BASE, ...over }));
    act(() => result.current.guard(action)());
    expect(action).toHaveBeenCalledTimes(1);
    expect(result.current.due).toBe(false);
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

    it('files that as the check and runs the action \u2014 no sheet, no photo', async () => {
      const action = vi.fn();
      const onFiled = vi.fn();
      const { result } = renderHook(() => useCustomerCheck({ ...BASE, onFiled, marked: MARKED }));
      expect(result.current.due).toBe(true);
      await act(async () => result.current.guard(action)());
      await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
      expect(m.submit).toHaveBeenCalledWith('job-1', { ...MARKED, clientReadingId: expect.stringMatching(/^rd_/) }, 2);
      expect(m.upload).not.toHaveBeenCalled();
      expect(onFiled).toHaveBeenCalledWith(147300);
      expect(result.current.sheet.isOpen).toBe(false);
      expect(result.current.due).toBe(false);
    });

    it('sends it once however many times the button is pressed while it is going', async () => {
      let land: (v: string) => void = () => {};
      m.submit.mockReturnValue(new Promise((resolve) => { land = resolve; }));
      const action = vi.fn();
      const { result } = renderHook(() => useCustomerCheck({ ...BASE, marked: MARKED }));
      act(() => result.current.guard(action)());
      act(() => result.current.guard(action)());
      await act(async () => land('sent'));
      await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
      expect(m.submit).toHaveBeenCalledTimes(1);
    });

    it('asks for the reading after all, with the reason, when the server refuses the marking\u2019s mileage', async () => {
      m.submit.mockRejectedValue(new MobileApiError('Mileage cannot be less than the last servicing mileage (147,143 km)', 400));
      const action = vi.fn();
      const { result } = renderHook(() => useCustomerCheck({ ...BASE, marked: { ...MARKED, odometer: 14730 } }));
      await act(async () => result.current.guard(action)());
      await waitFor(() => expect(result.current.sheet.isOpen).toBe(true));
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
