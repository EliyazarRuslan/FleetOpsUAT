/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AUTOSAVE_DEBOUNCE_MS, useConditionAutosave } from './useConditionAutosave';
import { uuid } from './conditionTestUtils';
import type { ConditionPayload } from '@/lib/offline/vehicleCondition';

vi.mock('@/lib/offline/vehicleCondition', () => ({ saveConditionOrQueue: vi.fn() }));

afterEach(() => vi.useRealTimers());

describe('useConditionAutosave', () => {
  const payload = (odo: number): ConditionPayload => ({
    id: uuid(1), odometerKm: odo, energy: null, fuelEighths: null, batteryPct: null, remarks: '', gps: { status: 'DENIED' }, capturedAt: 't', marks: [],
  });

  it('skips the opening state, debounces changes 1.2 s, and flush sends at once', async () => {
    vi.useFakeTimers();
    const save = vi.fn(async () => ({ status: 'queued' as const }));
    const { result, rerender } = renderHook(({ p }) => useConditionAutosave({ voucherId: '7', sectionKey: 'open', payload: p, enabled: true, save }), { initialProps: { p: payload(1) } });
    expect(save).not.toHaveBeenCalled();
    rerender({ p: payload(2) });
    rerender({ p: payload(3) });
    await act(async () => {
      vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
    });
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith('7', 'open', payload(3));
    expect(result.current.status).toBe('queued');
    await act(() => result.current.flush({ ...payload(3), gps: { status: 'OK', lat: 1, lng: 2 } }));
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('does nothing when disabled (locked)', async () => {
    vi.useFakeTimers();
    const save = vi.fn();
    const { rerender } = renderHook(({ p }) => useConditionAutosave({ voucherId: '7', sectionKey: 'open', payload: p, enabled: false, save }), { initialProps: { p: payload(1) } });
    rerender({ p: payload(2) });
    await act(async () => {
      vi.advanceTimersByTime(5000);
    });
    expect(save).not.toHaveBeenCalled();
  });
});
