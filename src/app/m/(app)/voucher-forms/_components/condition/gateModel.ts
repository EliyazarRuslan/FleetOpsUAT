// Pure: may this section be signed yet, and what to tell the CCR if not.
import type { PositionResult } from '@/lib/mobile/currentPosition';
import { walkaroundAngleList } from '@/lib/damageBilling/walkaround';
import type { ConditionPayload } from '@/lib/offline/vehicleCondition';
import type { ConditionGate } from './conditionGate';
import { readingsComplete, type Readings } from './readingsModel';

export function computeGate(args: {
  readings: Readings;
  confirmed: boolean;
  missingPhotoIds: readonly string[];
  numbers: ReadonlyMap<string, number>;
  /** Walk-around angles still needed (damage billing, CHECK_IN); undefined = the set is not required here. */
  missingAngles?: readonly string[];
  /** Walk-around angles whose shot is still uploading — not complete yet (signing now would 409). */
  uploadingAngles?: readonly string[];
}): ConditionGate {
  const { readings, confirmed, missingPhotoIds, numbers, missingAngles, uploadingAngles = [] } = args;
  const readingsOk = confirmed && readingsComplete(readings);
  const photosOk = missingPhotoIds.length === 0;
  const walkaroundOk = (missingAngles?.length ?? 0) === 0 && (missingAngles === undefined || uploadingAngles.length === 0);
  const progress = missingAngles
    ? { filled: Number(readingsOk) + Number(photosOk) + Number(walkaroundOk), total: 3 }
    : { filled: Number(readingsOk) + Number(photosOk), total: 2 };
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
  if (!walkaroundOk && (missingAngles?.length ?? 0) > 0) {
    const which = walkaroundAngleList(missingAngles ?? []);
    return { ready: false, reason: `Take the walk-around photos before signing — ${which} still needed.`, markId: null, progress };
  }
  if (!walkaroundOk) {
    const which = walkaroundAngleList(uploadingAngles);
    return { ready: false, reason: `Walk-around photos still uploading — ${which}. Wait a moment before signing.`, markId: null, progress };
  }
  return { ready: true, reason: null, markId: null, progress };
}

/** The walk-around part of the gate: undefined angles when the set is not required here. */
export function walkaroundGateOf(
  required: boolean, walkaround: { missing: readonly string[]; uploading: readonly string[] },
): { missingAngles?: readonly string[]; uploadingAngles?: readonly string[] } {
  return required ? { missingAngles: walkaround.missing, uploadingAngles: walkaround.uploading } : {};
}

/** GPS as the condition payload carries it. */
export function gpsPayload(pos: PositionResult | null): ConditionPayload['gps'] {
  if (!pos) return { status: 'UNAVAILABLE' };
  if (pos.status !== 'OK' || pos.lat === undefined || pos.lng === undefined) return { status: pos.status === 'OK' ? 'UNAVAILABLE' : pos.status };
  return { status: 'OK', lat: pos.lat, lng: pos.lng, ...(pos.accuracyM !== undefined ? { accuracyM: pos.accuracyM } : {}) };
}
