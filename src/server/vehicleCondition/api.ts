// Shared pieces of the mobile condition API (plan Task 1.8): error mapping,
// the baseline view a CCR may see, and the compare call.
import { NextResponse } from 'next/server';
import { compareConditions, type CompareResult, type CompareSide } from '@/lib/vehicleCondition/compare';
import { preopenQcEnabled } from '@/lib/preopen/flag';
import type { SectionConditionSpec } from '@/lib/vehicleCondition/types';
import type { VoucherCategory } from '@/lib/vehicleVouchers/types';
import { findPreopenBaseline } from '@/server/preopen/baseline';
import { ConditionError } from './errors';
import type { ConditionDetailDto, ConditionDto, ConditionPhotoDto } from './rows';
import { findBaseline } from './store.read';

/**
 * Autosave PUT budget per mobile user. The 1.2 s debounce caps one card at
 * ~750 saves in the window; 120 was spent by a CCR marking a whole exchange
 * form, which then refused the save a signature needs.
 */
export const CONDITION_PUT_LIMIT = { max: 900, windowMs: 15 * 60 * 1000 } as const;

/** The save made just before a signature (`?sign=1`): its own budget, never spent by autosave. */
export const CONDITION_SIGN_PUT_LIMIT = { max: 60, windowMs: 15 * 60 * 1000 } as const;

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

/**
 * What a cross-voucher baseline may show a CCR who is NOT on the voucher's job
 * (spec §7): the marks' position / type / severity — enough to pin "already
 * there" damage — and nothing typed or measured by the other inspector (no
 * note, no readings, no inspector, agreement, GPS or remarks). Applied before
 * the view AND the compare, so a delta (km driven, fuel shortfall) cannot leak
 * the other voucher's readings either.
 */
export function limitedBaseline(b: ConditionDto): ConditionDto {
  return {
    ...b,
    chassisNo: null, agreementNo: null, jobId: null, visitSeq: null,
    odometerKm: null, fuelEighths: null, batteryPct: null, cleanliness: null, remarks: '',
    gps: { status: b.gps.status, lat: null, lng: null, accuracyM: null },
    inspectorMobileUserId: null, inspectorName: null, capturedAt: null,
    marks: b.marks.map((m) => ({ ...m, note: '' })),
  };
}

/** Which section of which kind of voucher is asking (the rental open leg's pre-open baseline needs it). */
export interface BaselineSection {
  sectionKey: string;
  category: VoucherCategory;
}

/**
 * CHECK_IN (spec §6.2): same-voucher leg named by `baselineFrom`, else the
 * plate's latest locked CHECK_OUT. With pre-open QC on (plan Task 4.14), the
 * rental open leg (CHECK_OUT, PRIMARY, RENTAL template) gets the plate's
 * QC-passed pre-open instead ({@link findPreopenBaseline}); every other
 * CHECK_OUT / CHECKLIST — and the open leg with the flag off — gets none,
 * except a leg whose template names a section to carry ({@link carriedSection}).
 * A baseline from ANOTHER voucher is shown in full only when the caller is on
 * this voucher's job (`callerOnJob` — callerJobAccess OK); a manual /
 * foreign-job voucher gets {@link limitedBaseline} — typing a plate must not
 * reveal another vehicle's last readings or notes.
 */
export interface BaselineAccess {
  callerOnJob: boolean;
  /**
   * Back-To-Back B job (task 4 (c)): the voucher replacement A was really
   * handed out on (the parent job's). A replacement coming back compares with
   * that voucher's hand-over instead of this one's (waived on a B job).
   * Absent = this voucher only, as before.
   */
  handOverVoucherId?: number | null;
}

export async function baselineFor(
  spec: SectionConditionSpec,
  voucherId: number,
  vehicleNumber: string | null,
  access: BaselineAccess,
  section?: BaselineSection,
): Promise<ConditionDto | null> {
  if (!vehicleNumber) return null;
  if (isPreopenOpenLeg(spec, section)) {
    const preopen = await findPreopenBaseline({ voucherId, sectionKey: section.sectionKey, plate: vehicleNumber });
    return visibleBaseline(preopen, voucherId, access);
  }
  if (spec.role !== 'CHECK_IN') return carriedSection(spec, voucherId, vehicleNumber);
  const replacementBack = Boolean(spec.baselineFrom) && spec.vehicle === 'REPLACEMENT';
  // Only for the caller's own job (the hand-over voucher is another job's).
  const handOver = replacementBack && access.callerOnJob ? access.handOverVoucherId ?? null : null;
  const baseline = await findBaseline({
    vehicleNumber,
    ...(spec.baselineFrom ? { sameVoucher: { voucherId: handOver ?? voucherId, sectionKey: spec.baselineFrom } } : {}),
    // A replacement is handed over and returned on this one form (exchange), so its return
    // compares only with this voucher's hand-over — never, before that is signed, with the
    // car's record on another voucher (VF-000035 carried VF-000025's marks). A rental close
    // (the customer's own car) may be on another voucher than its open: it keeps the fall back.
    // A Back-To-Back B job's replacement compares with the parent voucher's hand-over, also that one only.
    ...(replacementBack ? { sameVoucherOnly: true } : {}),
  });
  return visibleBaseline(baseline, voucherId, access);
}

/**
 * A leg that is not a check-in has a baseline only when its template names an
 * earlier section of the SAME voucher to carry (`carryFrom` — exchange: the
 * customer's car going back out, after its check-in). Same voucher, so it is
 * shown in full; with that section unsigned or absent there is none.
 */
function carriedSection(spec: SectionConditionSpec, voucherId: number, vehicleNumber: string): Promise<ConditionDto | null> {
  if (!spec.carryFrom) return Promise.resolve(null);
  return findBaseline({ vehicleNumber, sameVoucher: { voucherId, sectionKey: spec.carryFrom }, sameVoucherOnly: true });
}

/** Rental open leg with pre-open QC on. Pure (env read only): the flag-off path makes no DB read. SWOP replacement never (E6). */
function isPreopenOpenLeg(spec: SectionConditionSpec, section: BaselineSection | undefined): section is BaselineSection {
  return spec.role === 'CHECK_OUT' && spec.vehicle === 'PRIMARY' && section?.category === 'RENTAL' && preopenQcEnabled();
}

function visibleBaseline(
  baseline: ConditionDto | null, voucherId: number, access: { callerOnJob: boolean },
): ConditionDto | null {
  if (!baseline) return null;
  return baseline.voucherId === voucherId || access.callerOnJob ? baseline : limitedBaseline(baseline);
}

/**
 * A CCR's own condition as the mobile API answers it: the store DTO minus each
 * photo's `originalUrl`. Originals keep the phone's full EXIF (GPS, device) and
 * are staff-only (GET /api/vehicle-checks/photos/[photoId]/original) — their
 * storage path is never handed to a phone.
 */
export type MobileConditionDto = Omit<ConditionDetailDto, 'photos'> & { photos: Omit<ConditionPhotoDto, 'originalUrl'>[] };

export function mobileConditionView(c: ConditionDetailDto): MobileConditionDto {
  return {
    ...c,
    // Allow-list (not omit) so a future staff-only column never leaks by default.
    photos: c.photos.map(({ id, markId, kind, angle, url, takenAt, gpsLat, gpsLng, createdAt }) => ({
      id, markId, kind, angle, url, takenAt, gpsLat, gpsLng, createdAt,
    })),
  };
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
