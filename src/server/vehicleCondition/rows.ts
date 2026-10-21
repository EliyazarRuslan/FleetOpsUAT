// DTOs, column lists, row mappers and the shared readers of the condition
// store. Readers take an Exec so they run in-tx (read-your-writes after an
// upsert) or on the read pool. Every WHERE is index-backed: conditions by PK
// or UX_vc_voucher_section, marks by IX_vcm_condition, photos by IX_vcp_condition.
import { sql } from '@/lib/db';
import type {
  ConditionRole, DamageType, DiagramType, DiagramView, EnergyKind, GpsStatus, MarkStatus, PhotoKind, Severity,
} from '@/lib/vehicleCondition/types';
import { intOrNull, iso, rows, strOrNull, type Row } from '@/server/vendorPortal/sqlRows';
import type { Exec } from './txn';

/*
 * Plate rule: fc_vehicle_conditions.vehicle_number is stored NORMALISED
 * (trimmed, upper-case, no whitespace — normalizePlate). Vouchers and the
 * fleet masters store plates as typed, so any lookup or join against them
 * must normalise BOTH sides: normalizePlate() on bound values, and
 * PLATE_NORM_SQL(column) on the other table's column.
 */
export { normalizePlate } from '@/server/vehicleHistory/util';

const SQL_COLUMN = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*|\.\[[A-Za-z_][A-Za-z0-9_]*\])?$/;

/** SQL-side plate normalisation for joins. `column` must be a constant identifier (e.g. `v.vehicle_number`). */
export function PLATE_NORM_SQL(column: string): string {
  if (!SQL_COLUMN.test(column)) throw new Error(`PLATE_NORM_SQL: not a column identifier: ${column}`);
  return `UPPER(REPLACE(${column}, ' ', ''))`;
}

export interface ConditionMarkDto {
  id: string;
  view: DiagramView;
  x: number;
  y: number;
  zone: string | null;
  damageType: DamageType;
  severity: Severity;
  note: string;
  status: MarkStatus;
  baselineMarkId: string | null;
  createdAt: string | null;
}

export interface ConditionPhotoDto {
  id: string;
  markId: string | null;
  kind: PhotoKind;
  angle: string | null;
  url: string;
  originalUrl: string | null;
  takenAt: string | null;
  gpsLat: number | null;
  gpsLng: number | null;
  createdAt: string | null;
}

export interface ConditionDto {
  id: string;
  voucherId: number;
  sectionKey: string;
  role: ConditionRole;
  vehicleNumber: string;
  chassisNo: string | null;
  agreementNo: string | null;
  jobId: string | null;
  visitSeq: number | null;
  diagramType: DiagramType;
  odometerKm: number | null;
  energy: EnergyKind | null;
  fuelEighths: number | null;
  batteryPct: number | null;
  cleanliness: string | null;
  remarks: string;
  gps: { status: GpsStatus; lat: number | null; lng: number | null; accuracyM: number | null };
  inspectorMobileUserId: string | null;
  inspectorName: string | null;
  capturedAt: string | null;
  baselineConditionId: string | null;
  lockedAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  marks: ConditionMarkDto[];
}

export interface ConditionDetailDto extends ConditionDto {
  photos: ConditionPhotoDto[];
}

export const CONDITION_COLUMNS = `c.id, c.voucher_id, c.section_key, c.role, c.vehicle_number, c.chassis_no,
  c.agreement_no, c.job_id, c.visit_seq, c.diagram_type, c.odometer_km, c.energy, c.fuel_eighths,
  c.battery_pct, c.cleanliness, c.remarks, c.gps_lat, c.gps_lng, c.gps_accuracy_m, c.gps_status,
  c.inspector_mobile_user_id, c.inspector_name, c.captured_at, c.baseline_condition_id, c.locked_at,
  c.created_at, c.updated_at`;

const MARK_COLUMNS = `m.id, m.condition_id, m.[view], m.x, m.y, m.zone, m.damage_type, m.severity, m.note,
  m.status, m.baseline_mark_id, m.created_at`;

const PHOTO_COLUMNS = `p.id, p.condition_id, p.mark_id, p.kind, p.angle, p.url, p.original_url, p.taken_at,
  p.gps_lat, p.gps_lng, p.created_at`;

const numOrNull = (v: unknown): number | null => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

export function mapMark(r: Row): ConditionMarkDto {
  return {
    id: String(r.id),
    view: String(r.view) as DiagramView,
    x: Number(r.x),
    y: Number(r.y),
    zone: strOrNull(r.zone),
    damageType: String(r.damage_type) as DamageType,
    severity: String(r.severity) as Severity,
    note: String(r.note ?? ''),
    status: String(r.status) as MarkStatus,
    baselineMarkId: strOrNull(r.baseline_mark_id),
    createdAt: iso(r.created_at),
  };
}

export function mapPhoto(r: Row): ConditionPhotoDto {
  return {
    id: String(r.id),
    markId: strOrNull(r.mark_id),
    kind: String(r.kind) as PhotoKind,
    angle: strOrNull(r.angle),
    url: String(r.url),
    originalUrl: strOrNull(r.original_url),
    takenAt: iso(r.taken_at),
    gpsLat: numOrNull(r.gps_lat),
    gpsLng: numOrNull(r.gps_lng),
    createdAt: iso(r.created_at),
  };
}

export function mapCondition(r: Row, marks: ConditionMarkDto[]): ConditionDto {
  return {
    id: String(r.id),
    voucherId: Number(r.voucher_id),
    sectionKey: String(r.section_key),
    role: String(r.role) as ConditionRole,
    vehicleNumber: String(r.vehicle_number ?? ''),
    chassisNo: strOrNull(r.chassis_no),
    agreementNo: strOrNull(r.agreement_no),
    jobId: strOrNull(r.job_id),
    visitSeq: intOrNull(r.visit_seq),
    diagramType: String(r.diagram_type) as DiagramType,
    odometerKm: intOrNull(r.odometer_km),
    energy: (strOrNull(r.energy) as EnergyKind | null) ?? null,
    fuelEighths: intOrNull(r.fuel_eighths),
    batteryPct: intOrNull(r.battery_pct),
    cleanliness: strOrNull(r.cleanliness),
    remarks: String(r.remarks ?? ''),
    gps: {
      status: String(r.gps_status) as GpsStatus,
      lat: numOrNull(r.gps_lat),
      lng: numOrNull(r.gps_lng),
      accuracyM: intOrNull(r.gps_accuracy_m),
    },
    inspectorMobileUserId: strOrNull(r.inspector_mobile_user_id),
    inspectorName: strOrNull(r.inspector_name),
    capturedAt: iso(r.captured_at),
    baselineConditionId: strOrNull(r.baseline_condition_id),
    lockedAt: iso(r.locked_at),
    createdAt: iso(r.created_at),
    updatedAt: iso(r.updated_at),
    marks,
  };
}

function groupBy<T>(items: T[], key: (t: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const item of items) out.set(key(item), [...(out.get(key(item)) ?? []), item]);
  return out;
}

/** All conditions of a voucher with marks + photos (3 seeks, ordered for stable output). */
export async function readVoucherConditions(exec: Exec, voucherId: number): Promise<ConditionDetailDto[]> {
  const cond = rows(await exec().input('voucher_id', sql.Int, voucherId).query(
    `SELECT ${CONDITION_COLUMNS} FROM fc_vehicle_conditions c WHERE c.voucher_id = @voucher_id ORDER BY c.section_key`,
  ));
  if (cond.length === 0) return [];
  const markRows = rows(await exec().input('voucher_id', sql.Int, voucherId).query(
    `SELECT ${MARK_COLUMNS} FROM fc_vehicle_conditions c
     JOIN fc_vehicle_condition_marks m ON m.condition_id = c.id
     WHERE c.voucher_id = @voucher_id ORDER BY m.created_at, m.id`,
  ));
  const photoRows = rows(await exec().input('voucher_id', sql.Int, voucherId).query(
    `SELECT ${PHOTO_COLUMNS} FROM fc_vehicle_conditions c
     JOIN fc_vehicle_condition_photos p ON p.condition_id = c.id
     WHERE c.voucher_id = @voucher_id ORDER BY p.created_at, p.id`,
  ));
  const marksBy = groupBy(markRows, (r) => String(r.condition_id));
  const photosBy = groupBy(photoRows, (r) => String(r.condition_id));
  return cond.map((r) => ({
    ...mapCondition(r, (marksBy.get(String(r.id)) ?? []).map(mapMark)),
    photos: (photosBy.get(String(r.id)) ?? []).map(mapPhoto),
  }));
}

/** One condition by id with marks + photos, or null. */
export async function readConditionDetail(exec: Exec, conditionId: string): Promise<ConditionDetailDto | null> {
  const cond = rows(await exec().input('id', sql.NVarChar(100), conditionId).query(
    `SELECT ${CONDITION_COLUMNS} FROM fc_vehicle_conditions c WHERE c.id = @id`,
  ))[0];
  if (!cond) return null;
  const marks = await readMarks(exec, conditionId, { excludeResolved: false });
  const photoRows = rows(await exec().input('condition_id', sql.NVarChar(100), conditionId).query(
    `SELECT ${PHOTO_COLUMNS} FROM fc_vehicle_condition_photos p WHERE p.condition_id = @condition_id ORDER BY p.created_at, p.id`,
  ));
  return { ...mapCondition(cond, marks), photos: photoRows.map(mapPhoto) };
}

export async function readMarks(
  exec: Exec, conditionId: string, opts: { excludeResolved: boolean },
): Promise<ConditionMarkDto[]> {
  const where = opts.excludeResolved ? `AND m.status <> 'RESOLVED'` : '';
  return rows(await exec().input('condition_id', sql.NVarChar(100), conditionId).query(
    `SELECT ${MARK_COLUMNS} FROM fc_vehicle_condition_marks m
     WHERE m.condition_id = @condition_id ${where} ORDER BY m.created_at, m.id`,
  )).map(mapMark);
}
