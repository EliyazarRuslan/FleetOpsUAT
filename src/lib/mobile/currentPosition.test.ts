/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { getPositionOnce, useCapturePosition } from './currentPosition';

type Ok = (p: unknown) => void;
type Err = (e: { code: number }) => void;

function setGeo(impl: ((ok: Ok, err: Err, o?: PositionOptions) => void) | null) {
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: impl ? { getCurrentPosition: vi.fn(impl) } : undefined,
  });
}
function setPerms(impl: unknown) {
  Object.defineProperty(navigator, 'permissions', { configurable: true, value: impl });
}
const fix = (latitude: number, longitude: number, accuracy = 5) => ({
  coords: { latitude, longitude, accuracy },
});

beforeEach(() => setPerms(undefined));
afterEach(() => {
  vi.useRealTimers();
  setGeo(null);
  setPerms(undefined);
});

describe('getPositionOnce', () => {
  it('rounds lat/lng to 6dp and accuracy to int', async () => {
    setGeo((ok) => ok(fix(1.23456789, 103.98765432, 12.6)));
    const r = await getPositionOnce();
    expect(r).toMatchObject({ status: 'OK', lat: 1.234568, lng: 103.987654, accuracyM: 13 });
    expect(typeof r.at).toBe('string');
  });

  it('passes default options', async () => {
    setGeo((ok) => ok(fix(1, 1)));
    await getPositionOnce();
    expect(navigator.geolocation.getCurrentPosition).toHaveBeenCalledWith(
      expect.any(Function),
      expect.any(Function),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 },
    );
  });

  it('maps PERMISSION_DENIED to DENIED', async () => {
    setGeo((_ok, err) => err({ code: 1 }));
    expect((await getPositionOnce()).status).toBe('DENIED');
  });

  it.each([2, 3])('maps error code %i to UNAVAILABLE', async (code) => {
    setGeo((_ok, err) => err({ code }));
    expect((await getPositionOnce()).status).toBe('UNAVAILABLE');
  });

  it('returns UNAVAILABLE without geolocation API', async () => {
    setGeo(null);
    expect((await getPositionOnce()).status).toBe('UNAVAILABLE');
  });

  it('returns UNAVAILABLE for out-of-range coordinates', async () => {
    setGeo((ok) => ok(fix(95, 10)));
    expect((await getPositionOnce()).status).toBe('UNAVAILABLE');
  });

  it('safety timer resolves UNAVAILABLE if the browser never calls back', async () => {
    vi.useFakeTimers();
    setGeo(() => {});
    const p = getPositionOnce({ timeoutMs: 2000 });
    await vi.advanceTimersByTimeAsync(2999);
    let done = false;
    void p.then(() => (done = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect((await p).status).toBe('UNAVAILABLE');
  });

  it('short-circuits to DENIED when permissions report denied', async () => {
    setGeo((ok) => ok(fix(1, 1)));
    setPerms({ query: vi.fn().mockResolvedValue({ state: 'denied' }) });
    expect((await getPositionOnce()).status).toBe('DENIED');
    expect(navigator.geolocation.getCurrentPosition).not.toHaveBeenCalled();
  });

  it('ignores a throwing permissions.query', async () => {
    setGeo((ok) => ok(fix(1, 2)));
    setPerms({ query: vi.fn().mockRejectedValue(new Error('nope')) });
    expect((await getPositionOnce()).status).toBe('OK');
  });
});

describe('useCapturePosition', () => {
  it('dedupes concurrent captures and records last', async () => {
    let call: Ok = () => {};
    setGeo((ok) => (call = ok));
    const { result } = renderHook(() => useCapturePosition());
    let p1!: Promise<unknown>;
    let p2!: Promise<unknown>;
    act(() => {
      p1 = result.current.capture();
      p2 = result.current.capture();
    });
    expect(p1).toBe(p2);
    await vi.waitFor(() => expect(navigator.geolocation.getCurrentPosition).toHaveBeenCalledTimes(1));
    expect(result.current.pending).toBe(true);
    await act(async () => {
      call(fix(1.5, 2.5));
      await p1;
    });
    expect(result.current.pending).toBe(false);
    expect(result.current.last).toMatchObject({ status: 'OK', lat: 1.5 });
  });
});
