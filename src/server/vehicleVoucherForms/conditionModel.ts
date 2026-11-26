// Layout MODEL of the voucher PDF's "Vehicle condition" block (spec §6.8,
// plan Task 4.1). Pure: turns a condition (+ its baseline) into the strings,
// pins and photo list the renderer draws. No pdf-lib here, so every decision
// (which views, pin numbers/colours, table rows, readings, captions) is unit
// testable without a PDF.
import { compareConditions, fuelLabelFor, type CompareSide } from '@/lib/vehicleCondition/compare';
import { FALLBACK_ZONES, getDiagram, resolveZone, type DiagramViewDef } from '@/lib/vehicleCondition/diagrams';
import type { ConditionRole, DiagramView, MarkStatus, Severity } from '@/lib/vehicleCondition/types';
import type { ConditionDetailDto, ConditionDto, ConditionMarkDto, ConditionPhotoDto } from '@/server/vehicleCondition/rows';
import { formatStamp } from '@/server/pdf/houseStyle';
import { walkaroundSetEnabled } from '@/lib/preopen/walkaroundFlag';
import { WALKAROUND_ANGLES, walkaroundAngleLabel } from '@/lib/damageBilling/walkaround';

/** A voucher is not an album: photos past this are summarised. */
export const MAX_CONDITION_PHOTOS = 24;

export const ROLE_LABEL: Record<ConditionRole, string> = {
  CHECK_OUT: 'Check-out', CHECK_IN: 'Check-in', CHECKLIST: 'Checklist',
};

export const VIEW_LABEL: Record<DiagramView, string> = {
  TOP: 'Top', FRONT: 'Front', REAR: 'Rear', LEFT: 'Left side', RIGHT: 'Right side', INTERIOR: 'Interior',
};

/** Print order of diagram views. */
const VIEW_ORDER: readonly DiagramView[] = ['TOP', 'LEFT', 'RIGHT', 'FRONT', 'REAR', 'INTERIOR'];

export type PinStyle = 'NEW_MINOR' | 'NEW_MAJOR' | 'PRE_EXISTING' | 'RESOLVED';

export const PIN_LEGEND: ReadonlyArray<{ style: PinStyle; label: string }> = [
  { style: 'NEW_MAJOR', label: 'New - major' },
  { style: 'NEW_MINOR', label: 'New - minor' },
  { style: 'PRE_EXISTING', label: 'Pre-existing' },
  { style: 'RESOLVED', label: 'Resolved' },
];

export interface ModelPin { number: number; x: number; y: number; style: PinStyle }
export interface ModelView { view: DiagramView; label: string; def: DiagramViewDef; pins: ModelPin[] }
export interface ModelRow { no: string; place: string; type: string; severity: string; status: string; note: string }
export interface ModelPhoto { url: string; caption: string }

export interface ConditionBlockModel {
  title: string;
  vehicleLine: string;
  views: ModelView[];
  rows: ModelRow[];
  readings: string[];
  photos: ModelPhoto[];
  hiddenPhotos: number;
}

export function pinStyle(status: MarkStatus, severity: Severity): PinStyle {
  if (status === 'RESOLVED') return 'RESOLVED';
  if (status === 'PRE_EXISTING') return 'PRE_EXISTING';
  return severity === 'MAJOR' ? 'NEW_MAJOR' : 'NEW_MINOR';
}

const titleCase = (s: string): string => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, '-');

function buildViews(c: ConditionDto, numbers: Map<string, number>): ModelView[] {
  const diagram = getDiagram(c.diagramType);
  const marked = new Set(c.marks.map((m) => m.view));
  return VIEW_ORDER.filter((v) => v === 'TOP' || marked.has(v)).map((view) => ({
    view,
    label: VIEW_LABEL[view],
    def: diagram.views[view],
    pins: c.marks.filter((m) => m.view === view).map((m) => ({
      number: numbers.get(m.id) ?? 0, x: m.x, y: m.y, style: pinStyle(m.status, m.severity),
    })),
  }));
}

function zoneLabel(c: ConditionDto, m: ConditionMarkDto): string {
  if (m.zone && m.zone.trim()) return m.zone.trim();
  return (resolveZone(c.diagramType, m.view, m.x, m.y) ?? FALLBACK_ZONES[m.view]).label;
}

function buildRows(c: ConditionDto, numbers: Map<string, number>): ModelRow[] {
  return c.marks.map((m) => ({
    no: String(numbers.get(m.id) ?? ''),
    place: `${VIEW_LABEL[m.view]} / ${zoneLabel(c, m)}`,
    type: titleCase(m.damageType),
    severity: titleCase(m.severity),
    status: titleCase(m.status),
    note: m.note.trim() || '-',
  }));
}

const side = (c: ConditionDto): CompareSide => ({
  odometerKm: c.odometerKm, energy: c.energy, fuelEighths: c.fuelEighths, batteryPct: c.batteryPct, marks: c.marks,
});

const km = (n: number): string => `${n.toLocaleString('en-SG')} km`;

/** `1.352100, 103.819800 ±12 m`, or `Location unavailable`. */
export function gpsLine(gps: ConditionDto['gps']): string {
  if (gps.status !== 'OK' || gps.lat === null || gps.lng === null) return 'Location unavailable';
  const acc = gps.accuracyM === null ? '' : ` ±${Math.round(gps.accuracyM)} m`;
  return `${gps.lat.toFixed(6)}, ${gps.lng.toFixed(6)}${acc}`;
}

function odometerLine(c: ConditionDto, baseline: ConditionDto | null, cmp: ReturnType<typeof compareConditions>): string {
  if (c.odometerKm === null) return 'Odometer: not recorded';
  const vs = baseline ? ROLE_LABEL[baseline.role].toLowerCase() : '';
  if (cmp.kmDriven !== null) return `Odometer: ${km(c.odometerKm)} (${km(cmp.kmDriven)} driven since ${vs})`;
  if (cmp.odometerWentBackwards) return `Odometer: ${km(c.odometerKm)} (lower than at ${vs} - check reading)`;
  return `Odometer: ${km(c.odometerKm)}`;
}

/** ` (2/8 short of check-out)` style comparison tail; '' without a comparable baseline. */
function deltaTail(delta: number | null, unit: string, lower: string, higher: string, vs: string): string {
  if (delta === null) return '';
  if (delta === 0) return ` (same as ${vs})`;
  return delta > 0 ? ` (${delta}${unit} ${lower} ${vs})` : ` (${-delta}${unit} ${higher} ${vs})`;
}

function energyLine(c: ConditionDto, baseline: ConditionDto | null, cmp: ReturnType<typeof compareConditions>): string | null {
  const vs = baseline ? ROLE_LABEL[baseline.role].toLowerCase() : '';
  if (c.energy === 'FUEL' && c.fuelEighths !== null) {
    return `Fuel: ${fuelLabelFor(c.fuelEighths)}${deltaTail(cmp.fuelShortfallEighths, '/8', 'short of', 'more than', vs)}`;
  }
  if (c.energy === 'EV' && c.batteryPct !== null) {
    return `Battery: ${c.batteryPct}%${deltaTail(cmp.evDropPct, '%', 'lower than', 'higher than', vs)}`;
  }
  return null;
}

function damageLine(cmp: ReturnType<typeof compareConditions>, marks: number): string {
  if (marks === 0) return 'Damage: none recorded';
  const { major, minor } = cmp.newMarks;
  return `Damage: ${major} new major, ${minor} new minor, ${cmp.preExisting} pre-existing, ${cmp.resolved} resolved`;
}

/** The job's location (address / workshop) when it has one; else the phone's GPS. */
function locationLine(c: ConditionDto, jobLocation: string | null): string {
  const place = jobLocation?.trim();
  if (place) return `Location: ${place}`;
  return c.gps.status === 'OK' && c.gps.lat !== null && c.gps.lng !== null ? `Location: ${gpsLine(c.gps)}` : gpsLine(c.gps);
}

function buildReadings(c: ConditionDto, baseline: ConditionDto | null, jobLocation: string | null): string[] {
  const cmp = compareConditions({ baseline: baseline ? side(baseline) : null, current: side(c) });
  const captured = formatStamp(c.capturedAt);
  return [
    damageLine(cmp, c.marks.length),
    odometerLine(c, baseline, cmp),
    energyLine(c, baseline, cmp),
    locationLine(c, jobLocation),
    `Inspected by ${c.inspectorName?.trim() || '-'}${captured ? ` - ${captured} SGT` : ''}`,
  ].filter((line): line is string => line !== null);
}

function photoCaption(p: ConditionPhotoDto, numbers: Map<string, number>, walkaroundSet: boolean): string {
  if (p.kind === 'MARK' && p.markId && numbers.has(p.markId)) return `Mark ${numbers.get(p.markId)}`;
  if (p.kind === 'WALKAROUND' && walkaroundSet) return p.angle ? `Walk-around - ${walkaroundAngleLabel(p.angle)}` : 'Walk-around';
  if (p.kind === 'WALKAROUND') return p.angle ? `Walkaround - ${p.angle}` : 'Walkaround';
  if (p.kind === 'DASHBOARD') return 'Dashboard';
  return p.angle ? `Photo - ${p.angle}` : 'Photo';
}

const ANGLE_ORDER: ReadonlyMap<string, number> = new Map(WALKAROUND_ANGLES.map((a, i) => [a.code, i]));
const angleRank = (p: ConditionPhotoDto): number => ANGLE_ORDER.get(p.angle ?? '') ?? ANGLE_ORDER.size;

/**
 * Mark photos first (by mark number), then the rest — stamped urls only.
 * With the walk-around set on (damage billing or pre-open), it follows the mark photos in
 * capture order (labelled by angle), ahead of dashboard / other photos; all
 * within the same MAX_CONDITION_PHOTOS cap.
 */
function buildPhotos(c: ConditionDetailDto, numbers: Map<string, number>): { photos: ModelPhoto[]; hidden: number } {
  const walkaroundSet = walkaroundSetEnabled();
  const isMark = (p: ConditionPhotoDto) => p.kind === 'MARK' && p.markId !== null && numbers.has(p.markId);
  const isSetShot = (p: ConditionPhotoDto) => walkaroundSet && p.kind === 'WALKAROUND';
  const ordered = [
    ...c.photos.filter(isMark).sort((a, b) => (numbers.get(a.markId!) ?? 0) - (numbers.get(b.markId!) ?? 0)),
    ...c.photos.filter(isSetShot).sort((a, b) => angleRank(a) - angleRank(b)),
    ...c.photos.filter((p) => !isMark(p) && !isSetShot(p)),
  ].filter((p) => /^\/(api\/)?uploads\//.test(p.url));
  return {
    photos: ordered.slice(0, MAX_CONDITION_PHOTOS).map((p) => ({ url: p.url, caption: photoCaption(p, numbers, walkaroundSet) })),
    hidden: Math.max(0, ordered.length - MAX_CONDITION_PHOTOS),
  };
}

export function buildConditionModel(
  c: ConditionDetailDto,
  baseline: ConditionDto | null,
  jobLocation: string | null = null,
): ConditionBlockModel {
  const numbers = new Map(c.marks.map((m, i) => [m.id, i + 1]));
  const { photos, hidden } = buildPhotos(c, numbers);
  const diagram = getDiagram(c.diagramType);
  return {
    title: `Vehicle condition - ${ROLE_LABEL[c.role]}`,
    vehicleLine: [c.vehicleNumber, diagram.label].filter(Boolean).join('  ·  '),
    views: buildViews(c, numbers),
    rows: buildRows(c, numbers),
    readings: buildReadings(c, baseline, jobLocation),
    photos,
    hiddenPhotos: hidden,
  };
}
