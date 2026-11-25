/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AUTOSAVE_DEBOUNCE_MS, useConditionAutosave } from './useConditionAutosave';
import { uuid } from './conditionTestUtils';
import type { ConditionPayload } from '@/lib/offline/vehicleCondition';

vi.mock('@/lib/offline/vehicleCondition', () => ({ saveConditionOrQueue: vi.fn() }));

import { MobileApiError } from '@/lib/mobile/client';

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
    expect(save).toHaveBeenCalledWith('7', 'open', payload(3), {});
    expect(result.current.status).toBe('queued');
    await act(() => result.current.flush({ ...payload(3), gps: { status: 'OK', lat: 1, lng: 2 } }));
    expect(save).toHaveBeenCalledTimes(2);
    // The save before a signature draws on its own server budget, never spent by autosave.
    expect(save).toHaveBeenLastCalledWith('7', 'open', { ...payload(3), gps: { status: 'OK', lat: 1, lng: 2 } }, { beforeSign: true });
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

  describe('flush reports how the save ended', () => {
    const flushWith = async (save: () => Promise<unknown>, enabled = true) => {
      const { result } = renderHook(() => useConditionAutosave({ voucherId: '7', sectionKey: 'repl-in', payload: payload(1), enabled, save: save as never }));
      let outcome: unknown;
      await act(async () => {
        outcome = await result.current.flush();
      });
      return { outcome, status: result.current.status };
    };

    it('saved, queued for later, or locked: fine to go on', async () => {
      expect((await flushWith(async () => ({ status: 'saved', data: { condition: null } }))).outcome).toEqual({ ok: true });
      expect((await flushWith(async () => ({ status: 'queued' }))).outcome).toEqual({ ok: true });
      expect((await flushWith(async () => ({ status: 'locked' }))).outcome).toEqual({ ok: true });
    });

    it('refused by the server: not ok, with the server’s own reason', async () => {
      const refused = await flushWith(async () => {
        throw new MobileApiError('No vehicle is known for this section', 422, 'NO_VEHICLE');
      });
      expect(refused).toEqual({ outcome: { ok: false, reason: 'No vehicle is known for this section' }, status: 'error' });
    });

    it('a conflict or an unknown failure: not ok, in plain words', async () => {
      expect((await flushWith(async () => ({ status: 'conflict', code: 'INVALID' }))).outcome).toMatchObject({ ok: false, reason: expect.stringContaining('another phone') });
      const unknown = await flushWith(async () => {
        throw new Error('boom');
      });
      expect(unknown.outcome).toMatchObject({ ok: false, reason: expect.stringContaining('did not accept') });
    });

    it('nothing to save here (read-only): fine to go on, nothing sent', async () => {
      const save = vi.fn();
      expect((await flushWith(save, false)).outcome).toEqual({ ok: true });
      expect(save).not.toHaveBeenCalled();
    });
  });
});
