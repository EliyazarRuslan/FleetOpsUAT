// Vehicle checks admin search (spec §6.10) — one paged query on the read pool.
// Mark counts come from the stored mark statuses (NEW / PRE_EXISTING /
// RESOLVED) via one OUTER APPLY aggregate; fuel / km deltas from the row's
// own baseline (baseline_condition_id) via one LEFT JOIN. No per-row reads.
import { z } from 'zod';
import { getReadPool, sql } from '@/lib/db';
import { CONDITION_ROLES, type ConditionRole } from '@/lib/vehicleCondition/types';
import { intOrNull, iso, rows, strOrNull, type Row } from '@/server/vendorPortal/sqlRows';
import { normalizePlate, PLATE_NORM_SQL } from './rows';
import { hasVehicleConditionSchema } from './schema';

export const VEHICLE_CHECKS_PAGE_SIZE = 50;

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const term = z.string().trim().min(1).max(50);

export const vehicleChecksQuerySchema = z.strictObject({
  plate: term.optional(),
  chassis: term.optional(),
  agreement: term.optional(),
  from: ymd.optional(),
  to: ymd.optional(),
  role: z.enum(CONDITION_ROLES).optional(),
  newDamage: z.literal('1').optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export type VehicleChecksQuery = z.infer<typeof vehicleChecksQuerySchema>;

export interface VehicleCheckRow {
  conditionId: string;
  voucherId: number;
  voucherType: string;
  sectionKey: string;
  role: ConditionRole;
  plate: string;
  agreementNo: string | null;
  capturedAt: string | null;
  inspector: string | null;
  locked: boolean;
  newMarks: { minor: number; major: number };
  preExisting: number;
  resolved: number;
  /** Positive = less fuel than at the baseline; null without a fuel baseline. */
  fuelShortfallEighths: number | null;
  /** null without a baseline odometer, or when it went backwards. */
  kmDriven: number | null;
  sentAt: string | null;
}

export interface VehicleChecksPage {
  rows: VehicleCheckRow[];
  total: number;
  page: number;
  pageSize: number;
}

const likeContains = (s: string): string => `%${s.replace(/[[\]%_]/g, (c) => `[${c}]`)}%`;

interface Where { clauses: string[]; bind: (req: sql.Request) => void }

/** Filters → WHERE clauses with bound values only. */
export function buildWhere(q: VehicleChecksQuery): Where {
  const clauses: string[] = [];
  const binds: ((req: sql.Request) => void)[] = [];
  const add = (clause: string, bind: (req: sql.Request) => void) => { clauses.push(clause); binds.push(bind); };
  const plate = q.plate ? normalizePlate(q.plate) : '';
  if (plate) add(`${PLATE_NORM_SQL('c.vehicle_number')} LIKE @plate`, (r) => r.input('plate', sql.NVarChar(60), likeContains(plate)));
  if (q.chassis) add('c.chassis_no = @chassis', (r) => r.input('chassis', sql.NVarChar(50), q.chassis!.toUpperCase()));
  if (q.agreement) add('c.agreement_no = @agreement', (r) => r.input('agreement', sql.NVarChar(50), q.agreement!));
  if (q.from) add('c.captured_at >= CAST(@from AS DATE)', (r) => r.input('from', sql.VarChar(10), q.from!));
  if (q.to) add('c.captured_at < DATEADD(DAY, 1, CAST(@to AS DATE))', (r) => r.input('to', sql.VarChar(10), q.to!));
  if (q.role) add('c.role = @role', (r) => r.input('role', sql.VarChar(16), q.role!));
  // "New damage" = a check-in that found damage not on its baseline.
  if (q.newDamage) {
    clauses.push(`c.role = 'CHECK_IN' AND EXISTS (SELECT 1 FROM fc_vehicle_condition_marks nm
                  WHERE nm.condition_id = c.id AND nm.status = 'NEW')`);
  }
  return { clauses, bind: (req) => binds.forEach((b) => b(req)) };
}

/** Row columns mapCheckRow reads — shared with the Vehicle History source. */
export const CHECK_ROW_COLUMNS = `c.id, c.voucher_id, v.voucher_type, c.section_key, c.role, c.vehicle_number, c.agreement_no,
         c.captured_at, c.inspector_name, c.locked_at, v.sent_at,
         c.energy, c.fuel_eighths, c.odometer_km,
         b.energy AS b_energy, b.fuel_eighths AS b_fuel_eighths, b.odometer_km AS b_odometer_km,
         ISNULL(mk.new_minor, 0) AS new_minor, ISNULL(mk.new_major, 0) AS new_major,
         ISNULL(mk.pre_existing, 0) AS pre_existing, ISNULL(mk.resolved, 0) AS resolved`;

/** FROM + joins for CHECK_ROW_COLUMNS: voucher, own baseline, one mark-count aggregate. */
export const CHECK_ROW_FROM = `FROM fc_vehicle_conditions c
  JOIN fc_vehicle_voucher_forms v ON v.id = c.voucher_id
  LEFT JOIN fc_vehicle_conditions b ON b.id = c.baseline_condition_id
  OUTER APPLY (
    SELECT SUM(CASE WHEN m.status = 'NEW' AND m.severity = 'MINOR' THEN 1 ELSE 0 END) AS new_minor,
           SUM(CASE WHEN m.status = 'NEW' AND m.severity = 'MAJOR' THEN 1 ELSE 0 END) AS new_major,
           SUM(CASE WHEN m.status = 'PRE_EXISTING' THEN 1 ELSE 0 END) AS pre_existing,
           SUM(CASE WHEN m.status = 'RESOLVED' THEN 1 ELSE 0 END) AS resolved
    FROM fc_vehicle_condition_marks m WHERE m.condition_id = c.id
  ) mk`;

const LIST_SQL = (where: string) => `
  SELECT ${CHECK_ROW_COLUMNS},
         COUNT(*) OVER () AS total_count
  ${CHECK_ROW_FROM}
  ${where}
  ORDER BY c.captured_at DESC, c.id DESC
  OFFSET @offset ROWS FETCH NEXT @page_size ROWS ONLY`;

export function mapCheckRow(r: Row): VehicleCheckRow {
  const fuel = r.b_energy === 'FUEL' && r.energy === 'FUEL' ? [intOrNull(r.b_fuel_eighths), intOrNull(r.fuel_eighths)] : [null, null];
  const km = [intOrNull(r.b_odometer_km), intOrNull(r.odometer_km)];
  const driven = km[0] != null && km[1] != null && km[1] >= km[0] ? km[1] - km[0] : null;
  return {
    conditionId: String(r.id),
    voucherId: Number(r.voucher_id),
    voucherType: String(r.voucher_type ?? ''),
    sectionKey: String(r.section_key),
    role: String(r.role) as ConditionRole,
    plate: String(r.vehicle_number ?? ''),
    agreementNo: strOrNull(r.agreement_no),
    capturedAt: iso(r.captured_at),
    inspector: strOrNull(r.inspector_name),
    locked: r.locked_at != null,
    newMarks: { minor: Number(r.new_minor) || 0, major: Number(r.new_major) || 0 },
    preExisting: Number(r.pre_existing) || 0,
    resolved: Number(r.resolved) || 0,
    fuelShortfallEighths: fuel[0] != null && fuel[1] != null ? fuel[0] - fuel[1] : null,
    kmDriven: driven,
    sentAt: iso(r.sent_at),
  };
}

export async function listVehicleChecks(q: VehicleChecksQuery): Promise<VehicleChecksPage> {
  const empty = { rows: [], total: 0, page: q.page, pageSize: VEHICLE_CHECKS_PAGE_SIZE };
  const pool = await getReadPool();
  if (!(await hasVehicleConditionSchema(pool))) return empty;
  const where = buildWhere(q);
  const req = pool.request()
    .input('offset', sql.Int, (q.page - 1) * VEHICLE_CHECKS_PAGE_SIZE)
    .input('page_size', sql.Int, VEHICLE_CHECKS_PAGE_SIZE);
  where.bind(req);
  const data = rows(await req.query(LIST_SQL(where.clauses.length ? `WHERE ${where.clauses.join(' AND ')}` : '')));
  return { ...empty, rows: data.map(mapCheckRow), total: data.length ? Number(data[0].total_count) : 0 };
}
