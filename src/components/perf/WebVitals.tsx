'use client';

import { useReportWebVitals } from 'next/web-vitals';
import { toVitalsPayload } from '@/lib/perf/vitalsPayload';

/**
 * Sends each page's real-user speed (LCP, INP, CLS, FCP, TTFB) to
 * /api/vitals, which writes it to the server log. Renders nothing.
 *
 * sendBeacon survives the page being closed or backgrounded — the moment
 * INP and CLS are usually final on phones. Best effort: a failed beacon is
 * simply dropped, never retried or queued offline.
 */
const ENDPOINT = '/api/vitals';

interface NetworkInformationLike {
  effectiveType?: string;
}

function report(metric: Parameters<Parameters<typeof useReportWebVitals>[0]>[0]): void {
  if (typeof navigator === 'undefined' || typeof navigator.sendBeacon !== 'function') return;
  const connection = (navigator as Navigator & { connection?: NetworkInformationLike }).connection;
  const payload = toVitalsPayload(metric, window.location.pathname, connection?.effectiveType);
  if (!payload) return;
  try {
    navigator.sendBeacon(ENDPOINT, new Blob([JSON.stringify(payload)], { type: 'application/json' }));
  } catch {
    // Beacon refused (quota, page unloading) — speed reporting is best effort.
  }
}

export function WebVitals(): null {
  // Module-level callback: a stable reference so the hook registers once.
  useReportWebVitals(report);
  return null;
}
