// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { useStartMileage } from './useStartMileage';

describe('useStartMileage', () => {
  it('hides the previous visit reading until this visit starts, then shows its own', () => {
    const { result } = renderHook(() => useStartMileage());
    act(() => result.current.hydrate({ lastServicingMileage: 79858, nextServicingMileage: 89858, currentMileage: 80500 }));
    expect(result.current.info(true).currentKm).toBeNull();
    expect(result.current.info(false).currentKm).toBe(80500);
    expect(result.current.jobKm).toBe(80500);

    act(() => result.current.openSheet());
    act(() => result.current.record(81204));
    expect(result.current.sheetOpen).toBe(false);
    expect(result.current.info(false)).toMatchObject({ lastServiceKm: 79858, nextServiceKm: 89858, currentKm: 81204 });
  });

  it('ignores a start without a reading (recovery lane)', () => {
    const { result } = renderHook(() => useStartMileage());
    act(() => result.current.openSheet());
    act(() => result.current.record(undefined));
    expect(result.current.sheetOpen).toBe(true);
    expect(result.current.info(false).currentKm).toBeNull();
  });
});
