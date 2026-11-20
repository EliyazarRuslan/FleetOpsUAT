// "No new damage" for one stage, as a condition payload: the stage's readings
// as they stand and the marks carried from the vehicle's last record,
// unchanged — exactly what the marking card would save had the driver opened
// it, confirmed the readings and drawn nothing. Pure — no React.
import { genId } from '@/lib/mobile/client';
import type { ConditionPayload } from '@/lib/offline/vehicleCondition';
import {
  buildPayload,
  startState,
  type ConditionsSection,
  type LocalDraft,
  type PrefillSection,
} from '@/app/m/(app)/voucher-forms/_components/condition/conditionApi';
import { gpsPayload } from '@/app/m/(app)/voucher-forms/_components/condition/gateModel';
import { readingsComplete, type Readings } from '@/app/m/(app)/voucher-forms/_components/condition/readingsModel';

/** The payload that records "nothing new": the stage's readings as they stand and its carried marks unchanged; null when there is no odometer or no fuel / battery reading to confirm. */
export function noNewDamagePayload(args: {
  conditionId: string;
  section: ConditionsSection | null;
  prefill: PrefillSection | null;
  draft: LocalDraft | null;
  now: Date;
}): ConditionPayload | null {
  const start = startState(args.section, args.prefill, args.draft, genId);
  // The vehicle's last odometer on record only asks the driver to check the
  // dashboard — it is not a reading this stage can confirm unseen.
  if (start.source.kind === 'last' || !readingsComplete(start.readings)) return null;
  return buildPayload({
    id: args.conditionId,
    readings: start.readings,
    marks: start.marks,
    // Like the card's save before any position was captured: no prompt from here.
    gps: gpsPayload(null),
    capturedAt: args.now.toISOString(),
  });
}

/** The readings a payload records — what "Confirm readings" is kept for. */
export function readingsOf(payload: ConditionPayload): Readings {
  return { odometerKm: payload.odometerKm, energy: payload.energy, fuelEighths: payload.fuelEighths, batteryPct: payload.batteryPct };
}
