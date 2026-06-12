'use client';

/**
 * Passive location streaming for mobile-web job forms.
 *
 * While `enabled`, watches the device position (high accuracy) and POSTs fixes
 * to `/api/mobile/location/ping` (bearer-authed via mobileApi). Client-side
 * throttle: at most one ping every 20s, and only when the device has moved
 * more than 25m since the last sent fix OR more than 60s have elapsed (the
 * server additionally throttles to 1 ping / 10s per user).
 *
 * Deliberately silent: permission denial and transient geolocation/network
 * errors never surface as exceptions — callers get a `denied` flag they MAY
 * display, but nothing here ever blocks the host form.
 */

import { useEffect, useRef, useState } from 'react';
import { mobileApi } from './client';

export interface UseLocationStreamOptions {
  /** Stream only while true; the watch is torn down when it flips off. */
  enabled: boolean;
  /** Vehicle number to tag pings with (omitted when empty). */
  vehicle?: string | null;
  /** Job / assignment id to tag pings with (omitted when empty). */
  jobId?: string | null;
}

export interface LocationStreamState {
  /** True once the watch is delivering fixes. */
  active: boolean;
  /** True when the user denied the geolocation permission. */
  denied: boolean;
}

const MIN_SEND_INTERVAL_MS = 20_000;
const FORCE_SEND_INTERVAL_MS = 60_000;
const MIN_MOVE_METERS = 25;
const EARTH_RADIUS_M = 6_371_000;

/** Great-circle distance between two WGS-84 points, in meters. */
function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function useLocationStream({
  enabled,
  vehicle,
  jobId,
}: UseLocationStreamOptions): LocationStreamState {
  // Status only changes from geolocation callbacks (external-system events);
  // `active` is derived from `enabled` so disabling needs no setState.
  const [status, setStatus] = useState<'idle' | 'active' | 'denied'>('idle');

  // Latest tags via refs so changing vehicle/jobId doesn't tear down the watch.
  const vehicleRef = useRef<string | null>(vehicle ?? null);
  const jobIdRef = useRef<string | null>(jobId ?? null);
  useEffect(() => {
    vehicleRef.current = vehicle ?? null;
    jobIdRef.current = jobId ?? null;
  }, [vehicle, jobId]);

  useEffect(() => {
    if (!enabled || typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      return;
    }

    let cancelled = false;
    let lastSentAt = 0;
    let lastLat: number | null = null;
    let lastLon: number | null = null;

    const onSuccess = (pos: GeolocationPosition) => {
      if (cancelled) return;
      setStatus('active');

      const { latitude: lat, longitude: lon, accuracy } = pos.coords;
      const now = Date.now();
      const elapsed = now - lastSentAt;

      // Hard floor: never more than one ping per 20s.
      if (elapsed < MIN_SEND_INTERVAL_MS) return;
      // Beyond the floor: send only on >25m movement, or every 60s regardless.
      if (lastLat !== null && lastLon !== null && elapsed < FORCE_SEND_INTERVAL_MS) {
        if (haversineMeters(lastLat, lastLon, lat, lon) <= MIN_MOVE_METERS) return;
      }

      lastSentAt = now;
      lastLat = lat;
      lastLon = lon;

      void mobileApi
        .post('/api/mobile/location/ping', {
          lat,
          lon,
          ...(Number.isFinite(accuracy) ? { accuracy } : {}),
          ...(vehicleRef.current ? { vehicle: vehicleRef.current } : {}),
          ...(jobIdRef.current ? { jobId: jobIdRef.current } : {}),
        })
        .catch(() => {
          // Network/server failure is non-fatal — next fix retries naturally.
        });
    };

    const onError = (err: GeolocationPositionError) => {
      if (cancelled) return;
      if (err.code === err.PERMISSION_DENIED) {
        setStatus('denied');
      }
      // POSITION_UNAVAILABLE / TIMEOUT: transient — keep the watch alive.
    };

    let watchId: number | null = null;
    try {
      watchId = navigator.geolocation.watchPosition(onSuccess, onError, {
        enableHighAccuracy: true,
        maximumAge: 10_000,
        timeout: 20_000,
      });
    } catch {
      // Geolocation unavailable (e.g. insecure context) — silently no-op.
    }

    return () => {
      cancelled = true;
      if (watchId !== null) {
        try {
          navigator.geolocation.clearWatch(watchId);
        } catch {
          // ignore — watch is already gone.
        }
      }
    };
  }, [enabled]);

  return {
    active: enabled && status === 'active',
    denied: status === 'denied',
  };
}
