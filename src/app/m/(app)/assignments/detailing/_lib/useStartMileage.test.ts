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

const setup = (currentMileage: number | null = null) => {
  const hook = renderHook(() => useStartMileage());
  act(() => hook.result.current.hydrate({ lastServicingMileage: 17190, currentMileage }));
  return hook;
};

describe('useStartMileage — typed (recovery lane) reading', () => {
  it('prefills from the card and keeps digits only', () => {
    const { result } = setup(20500);
    expect(result.current.editable().value).toBe('20500');
    act(() => result.current.editable().onChange('21,0a00 km'));
    expect(result.current.editable().value).toBe('21000');
  });

  it('treats blank as ok with no km', () => {
    const { result } = setup();
    let check = { ok: false, km: 1 as number | null };
    act(() => { check = result.current.checkTyped(); });
    expect(check).toEqual({ ok: true, km: null });
    expect(result.current.editable().error).toBeUndefined();
  });

  it('rejects a reading below the last servicing mileage', () => {
    const { result } = setup();
    act(() => result.current.editable().onChange('17000'));
    let check = { ok: true, km: null as number | null };
    act(() => { check = result.current.checkTyped(); });
    expect(check.ok).toBe(false);
    expect(result.current.editable().error).toMatch(/17,190/);
  });

  it('accepts a valid reading and feeds the gauge', () => {
    const { result } = setup();
    act(() => result.current.editable().onChange('18000'));
    let check = { ok: false, km: null as number | null };
    act(() => { check = result.current.checkTyped(); });
    expect(check).toEqual({ ok: true, km: 18000 });
    expect(result.current.info(false, true).currentKm).toBe(18000);
  });
});

describe('useStartMileage — a server-refused reading (flagRejected)', () => {
  it('puts the refused reading back in the field, editable, with the error highlighted', () => {
    const { result } = setup(20500);
    act(() => result.current.flagRejected({ code: 'MILEAGE_BELOW_SERVICE', currentKm: 1200, floorKm: 45000 }));
    const field = result.current.editable();
    expect(field.value).toBe('1200');
    expect(field.error).toBe('Cannot be less than the last servicing mileage (45,000 km).');
    // Still editable: typing clears the flag.
    act(() => result.current.editable().onChange('46000'));
    expect(result.current.editable()).toMatchObject({ value: '46000', error: undefined });
  });

  it('adopts the server floor when the card\'s is lower, so a re-entry below it is caught before sending', () => {
    const { result } = setup();
    act(() => result.current.flagRejected({ code: 'MILEAGE_BELOW_SERVICE', currentKm: 20000, floorKm: 45000 }));
    act(() => result.current.editable().onChange('30000'));
    let check = { ok: true, km: null as number | null };
    act(() => { check = result.current.checkTyped(); });
    expect(check.ok).toBe(false);
    expect(result.current.info(false, true).lastServiceKm).toBe(45000);
  });

  it('keeps the typed value when the response did not echo the reading', () => {
    const { result } = setup(20500);
    act(() => result.current.flagRejected({ code: 'MILEAGE_BELOW_SERVICE', currentKm: null, floorKm: null }));
    expect(result.current.editable().value).toBe('20500');
    expect(result.current.editable().error).toBe('Below the last servicing mileage. Correct it and resubmit.');
  });
});
