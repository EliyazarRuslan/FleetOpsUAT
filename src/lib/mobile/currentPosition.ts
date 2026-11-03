'use client';

/**
 * One-shot GPS capture for mobile-web forms. Never throws or rejects: every
 * failure maps to a GpsStatus so the host form is never blocked.
 */

import { useCallback, useRef, useState } from 'react';
import type { GpsStatus } from '@/lib/vehicleCondition/types';

export interface PositionResult {
  status: GpsStatus;
  lat?: number;
  lng?: number;
  accuracyM?: number;
  /** ISO timestamp, device clock — informational only. */
  at?: string;
}

export interface PositionOptions {
  timeoutMs?: number;
  maximumAgeMs?: number;
  highAccuracy?: boolean;
}

const DEFAULT_TIMEOUT_MS = 8000;
const DEFAULT_MAX_AGE_MS = 60_000;
const SAFETY_MARGIN_MS = 1000;
const PERMISSION_DENIED_CODE = 1;

const round6 = (n: number): number => Math.round(n * 1e6) / 1e6;
const unavailable = (): PositionResult => ({ status: 'UNAVAILABLE' });

async function permissionDenied(): Promise<boolean> {
  try {
    const perms = typeof navigator !== 'undefined' ? navigator.permissions : undefined;
    if (!perms?.query) return false;
    const res = await perms.query({ name: 'geolocation' });
    return res.state === 'denied';
  } catch {
    return false;
  }
}

function toResult(pos: GeolocationPosition): PositionResult {
  const { latitude, longitude, accuracy } = pos.coords;
  const valid =
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180;
  if (!valid) return unavailable();
  const result: PositionResult = {
    status: 'OK',
    lat: round6(latitude),
    lng: round6(longitude),
    at: new Date().toISOString(),
  };
  if (Number.isFinite(accuracy) && accuracy >= 0 && accuracy <= 100_000) {
    result.accuracyM = Math.round(accuracy);
  }
  return result;
}

function requestFix(opts: Required<PositionOptions>): Promise<PositionResult> {
  return new Promise<PositionResult>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => finish(unavailable()), opts.timeoutMs + SAFETY_MARGIN_MS);
    function finish(r: PositionResult) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(r);
    }
    try {
      navigator.geolocation.getCurrentPosition(
        (pos) => finish(toResult(pos)),
        (err) => finish(err?.code === PERMISSION_DENIED_CODE ? { status: 'DENIED' } : unavailable()),
        {
          enableHighAccuracy: opts.highAccuracy,
          timeout: opts.timeoutMs,
          maximumAge: opts.maximumAgeMs,
        },
      );
    } catch {
      finish(unavailable());
    }
  });
}

export async function getPositionOnce(opts: PositionOptions = {}): Promise<PositionResult> {
  try {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return unavailable();
    if (await permissionDenied()) return { status: 'DENIED' };
    return await requestFix({
      timeoutMs: opts.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      maximumAgeMs: opts.maximumAgeMs ?? DEFAULT_MAX_AGE_MS,
      highAccuracy: opts.highAccuracy ?? true,
    });
  } catch {
    return unavailable();
  }
}

export interface CapturePosition {
  capture: () => Promise<PositionResult>;
  last: PositionResult | null;
  pending: boolean;
}

/** Hook wrapper; concurrent captures share the in-flight promise. */
export function useCapturePosition(opts?: PositionOptions): CapturePosition {
  const [last, setLast] = useState<PositionResult | null>(null);
  const [pending, setPending] = useState(false);
  const inflight = useRef<Promise<PositionResult> | null>(null);
  const optsRef = useRef(opts); // options are read at first render; stable by design

  const capture = useCallback((): Promise<PositionResult> => {
    if (inflight.current) return inflight.current;
    setPending(true);
    const p = getPositionOnce(optsRef.current).then((r) => {
      inflight.current = null;
      setLast(r);
      setPending(false);
      return r;
    });
    inflight.current = p;
    return p;
  }, []);

  return { capture, last, pending };
}
