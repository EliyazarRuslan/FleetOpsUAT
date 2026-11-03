// Pure: may this section be signed yet, and what to tell the CCR if not.
import type { PositionResult } from '@/lib/mobile/currentPosition';
import type { ConditionPayload } from '@/lib/offline/vehicleCondition';
import type { ConditionGate } from './conditionGate';
import { readingsComplete, type Readings } from './readingsModel';

export function computeGate(args: {
  readings: Readings;
  confirmed: boolean;
  missingPhotoIds: readonly string[];
  numbers: ReadonlyMap<string, number>;
}): ConditionGate {
  const { readings, confirmed, missingPhotoIds, numbers } = args;
  const readingsOk = confirmed && readingsComplete(readings);
  const photosOk = missingPhotoIds.length === 0;
  const progress = { filled: Number(readingsOk) + Number(photosOk), total: 2 };
  if (!readingsOk) {
    return {
      ready: false,
      reason: readingsComplete(readings) ? 'Confirm the vehicle readings before signing.' : 'Enter and confirm the vehicle readings before signing.',
      markId: null,
      progress,
    };
  }
  if (!photosOk) {
    const n = missingPhotoIds.map((id) => numbers.get(id)).filter((v): v is number => v !== undefined).sort((a, b) => a - b);
    const which = n.length === 1 ? `mark ${n[0]}` : `marks ${n.join(', ')}`;
    return { ready: false, reason: `Major damage needs a photo — ${which}.`, markId: missingPhotoIds[0], progress };
  }
  return { ready: true, reason: null, markId: null, progress };
}

/** GPS as the condition payload carries it. */
export function gpsPayload(pos: PositionResult | null): ConditionPayload['gps'] {
  if (!pos) return { status: 'UNAVAILABLE' };
  if (pos.status !== 'OK' || pos.lat === undefined || pos.lng === undefined) return { status: pos.status === 'OK' ? 'UNAVAILABLE' : pos.status };
  return { status: 'OK', lat: pos.lat, lng: pos.lng, ...(pos.accuracyM !== undefined ? { accuracyM: pos.accuracyM } : {}) };
}
