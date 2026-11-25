// Client view of the condition endpoints (GET /conditions, GET /prefill) and
// the pure mapping from what they return to the editor's starting state.
import type { DiagramType, DiagramView, DamageType, EnergyKind, MarkStatus, Severity, ConditionRole } from '@/lib/vehicleCondition/types';
import type { CompareSide } from '@/lib/vehicleCondition/compare';
import type { ConditionPayload } from '@/lib/offline/vehicleCondition';
import type { MarkView } from './markModel';
import type { MarkPhoto } from './useMarkPhotos';
import { reconcileMarks } from './reconcile';
import { EMPTY_READINGS, readingsFromPrefill, type PrefillReading, type ReadingSource, type Readings } from './readingsModel';

export interface ApiMark {
  id: string;
  view: DiagramView;
  x: number;
  y: number;
  damageType: DamageType;
  severity: Severity;
  note: string;
  status: MarkStatus;
  baselineMarkId?: string | null;
}

export interface ApiCondition {
  id: string;
  diagramType: DiagramType;
  vehicleNumber: string;
  odometerKm: number | null;
  energy: EnergyKind | null;
  fuelEighths: number | null;
  batteryPct: number | null;
  remarks: string;
  capturedAt: string | null;
  lockedAt: string | null;
  marks: ApiMark[];
  photos?: { id: string; markId: string | null; kind: string; angle?: string | null; url: string }[];
}

export interface ApiBaseline extends Omit<ApiCondition, 'vehicleNumber' | 'remarks' | 'capturedAt' | 'photos'> {
  role: ConditionRole;
}

export interface ConditionsSection {
  sectionKey: string;
  role: ConditionRole;
  locked: boolean;
  condition: ApiCondition | null;
  baseline: ApiBaseline | null;
}

export interface PrefillSection {
  sectionKey: string;
  role: ConditionRole;
  vehicle: 'PRIMARY' | 'REPLACEMENT';
  vehicleNumber: string | null;
  vehicleModel: string | null;
  diagramType: DiagramType;
  readings: PrefillReading | null;
  /** Check-out only: the vehicle's last odometer on record, whichever job or voucher took it. */
  lastOdometer?: { odometerKm: number; capturedAt: string } | null;
  /** Job → agreement customer email; null when unknown. */
  customerEmail?: string | null;
}

export interface LocalDraft {
  payload: ConditionPayload;
  savedAt: number;
}

const toMark = (m: ApiMark, fromBaseline: boolean): MarkView => ({
  id: m.id, view: m.view, x: m.x, y: m.y, damageType: m.damageType, severity: m.severity,
  note: m.note ?? '', status: m.status, baselineMarkId: m.baselineMarkId ?? null,
  ...(fromBaseline ? { fromBaseline: true } : {}),
});

/** Baseline marks enter a fresh CHECK_IN as "already there", keyed to their origin. */
export function marksFromBaseline(baseline: ApiBaseline, newId: () => string): MarkView[] {
  return baseline.marks
    .filter((m) => m.status !== 'RESOLVED')
    .map((m) => ({ ...toMark(m, true), id: newId(), status: 'PRE_EXISTING' as const, baselineMarkId: m.id }));
}

/**
 * A condition can be saved before any odometer is typed (the first save lands
 * as the voucher opens). Its blank odometer then takes the reading known now —
 * the job's, else the vehicle's last — while whatever the CCR did answer stays.
 */
function withKnownOdometer(saved: Readings, prefill: PrefillSection | null): Pick<StartState, 'readings' | 'source'> {
  if (saved.odometerKm != null) return { readings: saved, source: { kind: 'saved' } };
  const reading = prefill?.readings ?? null;
  if (reading) {
    const known = readingsFromPrefill(reading);
    const readings = saved.energy ? { ...saved, odometerKm: known.odometerKm } : known;
    return { readings, source: { kind: 'prefill', reading } };
  }
  const last = prefill?.lastOdometer ?? null;
  if (last) return { readings: { ...saved, odometerKm: last.odometerKm }, source: { kind: 'last', capturedAt: last.capturedAt } };
  return { readings: saved, source: { kind: 'saved' } };
}

export interface StartState {
  marks: MarkView[];
  photos: MarkPhoto[];
  readings: Readings;
  source: ReadingSource;
}

/**
 * Where a section's editor starts: an unsynced phone draft beats the server
 * copy, the server copy beats a fresh start; a fresh CHECK_IN carries the
 * baseline's marks; readings fall back to the visit's prefill reading, then to the vehicle's
 * last recorded odometer.
 */
export function startState(
  section: ConditionsSection | null,
  prefill: PrefillSection | null,
  draft: LocalDraft | null,
  newId: () => string,
): StartState {
  const server = section?.condition ?? null;
  const photos: MarkPhoto[] = (server?.photos ?? [])
    .filter((p) => p.markId)
    .map((p) => ({ clientPhotoId: p.id, markId: p.markId as string, previewUrl: p.url, url: p.url, state: 'uploaded' }));
  const saved = draft?.payload ?? server;
  if (saved) {
    const local = (saved.marks ?? []).map((m) => toMark(m as ApiMark, Boolean(m.baselineMarkId)));
    // A phone draft (or a save made before the carry) may lack the carried check-out marks.
    // With the section loaded, a carried mark citing another record of the vehicle is dropped.
    const marks = [...reconcileMarks(local, server?.marks ?? [], section?.baseline?.marks ?? [], newId, { pruneStale: section !== null })];
    const readings: Readings = {
      odometerKm: saved.odometerKm ?? null,
      energy: saved.energy ?? null,
      fuelEighths: saved.fuelEighths ?? null,
      batteryPct: saved.batteryPct ?? null,
    };
    return { marks, photos, ...withKnownOdometer(readings, prefill) };
  }
  const marks = section?.baseline ? marksFromBaseline(section.baseline, newId) : [];
  const reading = prefill?.readings ?? null;
  if (reading) return { marks, photos, readings: readingsFromPrefill(reading), source: { kind: 'prefill', reading } };
  const last = prefill?.lastOdometer ?? null;
  return last
    ? { marks, photos, readings: { ...EMPTY_READINGS, odometerKm: last.odometerKm }, source: { kind: 'last', capturedAt: last.capturedAt } }
    : { marks, photos, readings: EMPTY_READINGS, source: { kind: 'none' } };
}

/** The comparison's baseline side (CHECK_IN only). */
export function baselineSide(b: ApiBaseline | null): CompareSide | null {
  if (!b) return null;
  return { odometerKm: b.odometerKm, energy: b.energy, fuelEighths: b.fuelEighths, batteryPct: b.batteryPct, marks: b.marks };
}

/** The PUT body: wire marks (no UI-only flags), schema-consistent readings. */
export function buildPayload(args: {
  id: string;
  readings: Readings;
  marks: readonly MarkView[];
  gps: ConditionPayload['gps'];
  capturedAt: string;
  remarks?: string;
}): ConditionPayload {
  const { readings: r } = args;
  return {
    id: args.id,
    odometerKm: r.odometerKm,
    energy: r.energy,
    fuelEighths: r.energy === 'FUEL' ? r.fuelEighths : null,
    batteryPct: r.energy === 'EV' ? r.batteryPct : null,
    remarks: args.remarks ?? '',
    gps: args.gps,
    capturedAt: args.capturedAt,
    marks: args.marks.map((m) => ({
      id: m.id, view: m.view, x: m.x, y: m.y, damageType: m.damageType, severity: m.severity,
      note: m.note, status: m.status, baselineMarkId: m.baselineMarkId ?? null,
    })),
  };
}
