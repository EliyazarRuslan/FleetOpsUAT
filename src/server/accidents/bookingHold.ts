// Booking guard (spec 2026-10-23 §6): may this vehicle be dispatched while it
// has an open accident case? Every hooked endpoint calls guardBooking() and
// then recordBookingOverride() BEFORE its first write — an override that
// cannot be audited is a failed booking. Flag off (or no schema) = no read,
// no hold, no change to the endpoint's behaviour or body.
import { NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { getReadPool, sql } from '@/lib/db';
import { accidentSasEnabled } from '@/lib/accidents/flag';
import {
  ACCIDENT_HOLD_CODE, LEGACY_OPEN_SECTIONS, holdOverrideSchema, worstHold, worstOf, type AccidentHold, type HoldRow,
} from '@/lib/accidents/bookingHold';
import { ACCIDENT_MANAGEMENT_GRANTS } from '@/lib/accidents/permissions';
import { STATUS_LABELS } from '@/lib/accidents/vocabulary';
import { normalizeVehiclePlate } from '@/lib/vehiclePlate';
import { requirePrincipalAction } from '@/server/accessControl';
import type { AuthUser, Role } from '@/types/auth';
import { recordEvent } from './events';
import { hasAccidentManagementSchema } from './schema';
import { inAccidentTransaction } from './txn';

const OVERRIDE_ACTION = 'override-hold';
const OVERRIDE_LEGACY_ROLES: Role[] = [
  'super_admin', ...ACCIDENT_MANAGEMENT_GRANTS.filter((g) => g.action === OVERRIDE_ACTION).map((g) => g.role),
];

const SECTION_PARAMS = LEGACY_OPEN_SECTIONS.map((_, i) => `@s${i}`).join(', ');

async function surfaceOn(): Promise<boolean> {
  return accidentSasEnabled() && hasAccidentManagementSchema(await getReadPool());
}

const noHold = (plate: string): AccidentHold => worstHold(plate, []);

/**
 * The plate's worst open accident hold. One read: open incident cases, plus
 * legacy rows still in an open-repair band. The plate is normalised on BOTH
 * sides (upper-case, no spaces / hyphens), so a register row typed as
 * "SBA 1234-A" still holds the car. That expression is not sargable — the read
 * scans fc_accident_cases instead of seeking IX_fc_accident_cases_vehicle_status
 * (small table; a persisted normalised-plate column would restore the seek).
 */
export async function vehicleAccidentHold(rawPlate: string): Promise<AccidentHold> {
  const plate = normalizeVehiclePlate(rawPlate);
  if (!plate || !(await surfaceOn())) return noHold(plate);
  const req = (await getReadPool()).request().input('vn', sql.NVarChar(50), plate);
  LEGACY_OPEN_SECTIONS.forEach((s, i) => req.input(`s${i}`, sql.NVarChar(200), s));
  const r = await req.query<HoldRow>(`
    SELECT id, incident_no, status, severity, section
    FROM fc_accident_cases
    WHERE UPPER(REPLACE(REPLACE(vehicle_number, ' ', ''), '-', '')) = @vn
      AND ((incident_no IS NOT NULL AND status IS NOT NULL AND status <> 'CLOSED')
        OR (incident_no IS NULL AND section IN (${SECTION_PARAMS})))
    ORDER BY created_at DESC`);
  return worstHold(plate, r.recordset);
}

export interface BookingOverride {
  reason: string;
  holds: AccidentHold[];
}

export type BookingGuard =
  | { ok: true; hold: AccidentHold | null; override: BookingOverride | null }
  | { ok: false; response: NextResponse };

/** No hold applies — the starting value for an endpoint that guards only some requests. */
export const BOOKING_CLEAR: BookingGuard = { ok: true, hold: null, override: null };

async function mayOverrideHold(user: AuthUser): Promise<boolean> {
  try {
    await requirePrincipalAction(user, 'accidents', OVERRIDE_ACTION, { legacyRoles: OVERRIDE_LEGACY_ROLES });
    return true;
  } catch (error) {
    if (error instanceof AuthError) return false;
    throw error;
  }
}

const OFFICE_NEXT_STEP = 'Clear the case or ask a manager to override.';
const FIELD_NEXT_STEP = 'Ask the office to clear the case or release the vehicle.';

function holdMessage(hold: AccidentHold, nextStep = OFFICE_NEXT_STEP): string {
  const stage = hold.status ? STATUS_LABELS[hold.status] : 'open';
  const severity = hold.severity === 'MAJOR' ? ' (major)' : '';
  return `${hold.plate} is on accident hold: case ${hold.incidentNo ?? hold.caseId} is ${stage}${severity}. ${nextStep}`;
}

function blockedResponse(hold: AccidentHold, canOverride: boolean, nextStep?: string): NextResponse {
  const { plate, caseId, incidentNo, status, severity } = hold;
  return NextResponse.json(
    { success: false, error: holdMessage(hold, nextStep), code: ACCIDENT_HOLD_CODE, plate, caseId, incidentNo, status, severity, canOverride },
    { status: 409 },
  );
}

const failure = (status: number, error: string, code: string): BookingGuard => ({
  ok: false, response: NextResponse.json({ success: false, error, code }, { status }),
});

/**
 * Hold check for the plates a booking puts into service. WARN → proceed with
 * the hold attached; BLOCK → 409 unless `rawOverride` carries a reason and the
 * caller holds accidents:override-hold.
 */
async function platesHolds(plates: ReadonlyArray<string | null | undefined>): Promise<AccidentHold[]> {
  const unique = [...new Set(plates.map((p) => normalizeVehiclePlate(p ?? '')).filter(Boolean))];
  return Promise.all(unique.map(vehicleAccidentHold));
}

export async function guardBooking(
  user: AuthUser, plates: ReadonlyArray<string | null | undefined>, rawOverride: unknown,
): Promise<BookingGuard> {
  if (!accidentSasEnabled()) return BOOKING_CLEAR;
  const holds = await platesHolds(plates);
  const blocked = holds.filter((h) => h.level === 'BLOCK');
  if (blocked.length === 0) return { ok: true, hold: worstOf(holds), override: null };

  const canOverride = await mayOverrideHold(user);
  if (rawOverride == null) return { ok: false, response: blockedResponse(blocked[0], canOverride) };
  const parsed = holdOverrideSchema.safeParse(rawOverride);
  if (!parsed.success) return failure(400, parsed.error.issues[0]?.message ?? 'Invalid override', 'INVALID_OVERRIDE');
  if (!canOverride) return failure(403, 'You cannot override an accident hold — ask a manager', 'OVERRIDE_DENIED');
  return { ok: true, hold: blocked[0], override: { reason: parsed.data.reason, holds: blocked } };
}

/**
 * Field-staff variant (mobile /m): same rules, but there is no override on
 * the phone — a BLOCK is a 409 telling the CCR to ask the office.
 */
export async function guardMobileBooking(plates: ReadonlyArray<string | null | undefined>): Promise<BookingGuard> {
  if (!accidentSasEnabled()) return BOOKING_CLEAR;
  const holds = await platesHolds(plates);
  const blocked = holds.find((h) => h.level === 'BLOCK');
  if (blocked) return { ok: false, response: blockedResponse(blocked, false, FIELD_NEXT_STEP) };
  return { ok: true, hold: worstOf(holds), override: null };
}

/** Extra response fields: `accidentHold` when a hold applied (WARN, or an overridden BLOCK). */
export function holdResponseExtra(guard: BookingGuard): { accidentHold?: AccidentHold } {
  return guard.ok && guard.hold ? { accidentHold: guard.hold } : {};
}

export interface OverrideContext {
  /** Screen / endpoint the booking came through, e.g. "Rental check-out". */
  where: string;
  /** Job id, rental event, exchange ref… */
  ref?: string | null;
}

/**
 * Audit an override: one BOOKING_OVERRIDE event per blocked case, in one
 * transaction. Call it AFTER the guard and BEFORE the booking's first write.
 * Returns null when there is nothing to record or it was recorded; when the
 * audit cannot be written it returns a 503 the caller must return as is — the
 * booking does not happen without its audit trail.
 */
export async function recordBookingOverride(guard: BookingGuard, user: AuthUser, ctx: OverrideContext): Promise<NextResponse | null> {
  if (!guard.ok || !guard.override) return null;
  const { reason, holds } = guard.override;
  try {
    // One request at a time on a transaction: the events are chained, not parallel.
    await inAccidentTransaction((exec) => holds.reduce((previous, hold) => previous.then(() => (hold.caseId
      ? recordEvent(exec, hold.caseId, {
        kind: 'BOOKING_OVERRIDE',
        from: hold.status,
        to: [ctx.where, ctx.ref, hold.plate].filter(Boolean).join(' · '),
        note: `${reason} (by ${user.email})`,
      }, { userId: user.userId })
      : undefined)), Promise.resolve()), 'recordBookingOverride');
    return null;
  } catch (error) {
    console.error(`[accidents] BOOKING_OVERRIDE audit failed (${ctx.where} ${ctx.ref ?? ''}) — booking refused:`, error);
    return NextResponse.json(
      { success: false, error: 'The override could not be recorded, so nothing was booked. Try again.', code: 'OVERRIDE_AUDIT_FAILED' },
      { status: 503 },
    );
  }
}
