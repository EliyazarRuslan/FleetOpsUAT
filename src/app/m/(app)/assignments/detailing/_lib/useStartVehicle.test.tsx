// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { useStartVehicle } from './useStartVehicle';

describe('useStartVehicle', () => {
  it('begin: opens the picker when a choice is needed, else reads the customer vehicle', () => {
    const openSheet = vi.fn();
    const { result } = renderHook(() => useStartVehicle(2));
    act(() => result.current.begin('choose', openSheet));
    expect(result.current.pickerOpen).toBe(true);
    expect(openSheet).not.toHaveBeenCalled();
    act(() => result.current.pick('REPLACEMENT', openSheet));
    expect(result.current).toMatchObject({ role: 'REPLACEMENT', pickerOpen: false });
    expect(openSheet).toHaveBeenCalledTimes(1);
    act(() => result.current.begin('customer', openSheet));
    expect(result.current.role).toBe('USER');
    expect(openSheet).toHaveBeenCalledTimes(2);
  });

  it('begin on a recovery job driving a replacement out: straight to the replacement, no picker', () => {
    const openSheet = vi.fn();
    const { result } = renderHook(() => useStartVehicle(1));
    act(() => result.current.begin('replacement', openSheet));
    expect(result.current).toMatchObject({ role: 'REPLACEMENT', pickerOpen: false });
    expect(openSheet).toHaveBeenCalledTimes(1);
  });

  it('a Start that read the replacement marks this visit, not the next one', () => {
    let seq = 2;
    const { result, rerender } = renderHook(() => useStartVehicle(seq));
    act(() => result.current.pick('REPLACEMENT', vi.fn()));
    act(() => result.current.recordStart(true));
    expect(result.current).toMatchObject({ replacementReadAtStart: true, customerRead: false });
    seq = 3;
    rerender();
    expect(result.current).toMatchObject({ replacementReadAtStart: false, customerRead: false });
  });

  it('a Start without a check (recovery lane) marks nothing', () => {
    const { result } = renderHook(() => useStartVehicle(2));
    act(() => result.current.recordStart(false));
    expect(result.current.customerRead).toBe(false);
  });

  it('hydrates per-visit flags from the card, with 0 for a legacy job without pairs', () => {
    const { result, rerender } = renderHook(({ s }: { s: number | null }) => useStartVehicle(s), { initialProps: { s: 2 as number | null } });
    act(() => result.current.hydrate({ customerReadVisitSeqs: [1, 2], replacementStartVisitSeqs: [0] }));
    expect(result.current).toMatchObject({ customerRead: true, replacementReadAtStart: false });
    rerender({ s: null });
    expect(result.current).toMatchObject({ customerRead: false, replacementReadAtStart: true });
  });
});
