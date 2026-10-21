// Shared pieces of the mobile condition API (plan Task 1.8): error mapping,
// the baseline view a CCR may see, and the compare call.
import { NextResponse } from 'next/server';
import { compareConditions, type CompareResult, type CompareSide } from '@/lib/vehicleCondition/compare';
import type { SectionConditionSpec } from '@/lib/vehicleCondition/types';
import { ConditionError } from './errors';
import type { ConditionDto } from './rows';
import { findBaseline } from './store.read';

/** PUT budget per mobile user — a debounced autosave stays well under it. */
export const CONDITION_PUT_LIMIT = { max: 120, windowMs: 15 * 60 * 1000 } as const;

/** Template section keys are kebab/lower-case; anything else is not a section. */
export const SECTION_KEY = /^[a-z0-9][a-z0-9-]{0,59}$/;

export function conditionErrorResponse(error: ConditionError): NextResponse {
  return NextResponse.json(
    {
      success: false,
      error: error.message,
      code: error.code,
      ...(error.existingId ? { existingId: error.existingId } : {}),
    },
    { status: error.status },
  );
}

/**
 * The baseline as shown to the CCR: readings + marks (ids for the
 * pre-existing pins) only — no other voucher's agreement, inspector, GPS or
 * photos.
 */
export interface BaselineView {
  id: string;
  role: ConditionDto['role'];
  diagramType: ConditionDto['diagramType'];
  odometerKm: number | null;
  energy: ConditionDto['energy'];
  fuelEighths: number | null;
  batteryPct: number | null;
  lockedAt: string | null;
  marks: {
    id: string; view: string; x: number; y: number; zone: string | null;
    damageType: string; severity: string; note: string; status: string;
  }[];
}

export function baselineView(b: ConditionDto): BaselineView {
  return {
    id: b.id,
    role: b.role,
    diagramType: b.diagramType,
    odometerKm: b.odometerKm,
    energy: b.energy,
    fuelEighths: b.fuelEighths,
    batteryPct: b.batteryPct,
    lockedAt: b.lockedAt,
    marks: b.marks.map(({ id, view, x, y, zone, damageType, severity, note, status }) => ({
      id, view, x, y, zone, damageType, severity, note, status,
    })),
  };
}

/** CHECK_IN only (spec §6.2): same-voucher leg named by `baselineFrom`, else the plate's latest locked CHECK_OUT. */
export async function baselineFor(
  spec: SectionConditionSpec,
  voucherId: number,
  vehicleNumber: string | null,
): Promise<ConditionDto | null> {
  if (spec.role !== 'CHECK_IN' || !vehicleNumber) return null;
  return findBaseline({
    vehicleNumber,
    ...(spec.baselineFrom ? { sameVoucher: { voucherId, sectionKey: spec.baselineFrom } } : {}),
  });
}

const side = (c: ConditionDto): CompareSide => ({
  odometerKm: c.odometerKm,
  energy: c.energy,
  fuelEighths: c.fuelEighths,
  batteryPct: c.batteryPct,
  marks: c.marks,
});

export function compareWith(baseline: ConditionDto | null, current: ConditionDto): CompareResult {
  return compareConditions({ baseline: baseline ? side(baseline) : null, current: side(current) });
}
