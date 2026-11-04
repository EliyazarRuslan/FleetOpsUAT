/**
 * Recovery-lane Current Mileage refused by the server because it is below the
 * vehicle's last servicing mileage (400 `MILEAGE_BELOW_SERVICE`). The reading
 * is never dropped: a live send shows the error on the field, and a queued
 * (offline) send is set aside as needing attention until the CCR corrects it.
 *
 * Shared by the offline queue (`queue.ts` — mirrored in `public/sw-replay.js`),
 * the Sync screen and the detailing form. Pure.
 */
import { formatKm } from '@/lib/mileage';

export const MILEAGE_BELOW_SERVICE = 'MILEAGE_BELOW_SERVICE';

/** What the server refused: the reading sent, and the floor it was checked against. */
export interface MileageRejection {
  code: typeof MILEAGE_BELOW_SERVICE;
  /** The Current Mileage that was sent (null when the response did not echo it). */
  currentKm: number | null;
  /** The last servicing mileage it was checked against (null when absent). */
  floorKm: number | null;
}

function kmOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null;
}

/** The rejection carried by a parsed error body, or null for any other error. */
export function mileageRejectionFrom(body: unknown): MileageRejection | null {
  if (typeof body !== 'object' || body === null) return null;
  const rec = body as Record<string, unknown>;
  if (rec.code !== MILEAGE_BELOW_SERVICE) return null;
  return { code: MILEAGE_BELOW_SERVICE, currentKm: kmOrNull(rec.currentMileage), floorKm: kmOrNull(rec.floorKm) };
}

/** Same as {@link mileageRejectionFrom}, from a raw (possibly non-JSON) response body. */
export function mileageRejectionFromText(text: string): MileageRejection | null {
  try {
    return mileageRejectionFrom(JSON.parse(text));
  } catch {
    return null;
  }
}

/** The CCR-facing notice, e.g. "Current mileage 1,200 km is below the last service reading (5,000 km). Correct it and resubmit." */
export function mileageRejectionNotice(r: Pick<MileageRejection, 'currentKm' | 'floorKm'>): string {
  const reading = r.currentKm != null ? `Current mileage ${formatKm(r.currentKm)} km` : 'Current mileage';
  const floor = r.floorKm != null ? ` (${formatKm(r.floorKm)} km)` : '';
  return `${reading} is below the last service reading${floor}. Correct it and resubmit.`;
}
