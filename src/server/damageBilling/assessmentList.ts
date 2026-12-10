// "To assess" list (spec 2026-10-26 §7): locked close-rental CHECK_IN
// conditions with something billable and no assessment yet, plus existing
// assessments by status. One paged query + one badge-count query, read pool.
//
// Billable = a NEW mark, a fuel shortfall, an EV returned below its target
// (80%, or the hand-out % when lower — mirrors lib/damageBilling/evShortfall;
// only with a check-out baseline row, as the engine's hasBaseline), dirty
// (condition column or the Close voucher's cleanliness = NO), a missing key /
// accessory, or warning lights ON. Mileage needs a typed allowance, so it
// never puts a check-in on the list by itself. Open-leg answers (missing-item
// hints) come from the Open voucher a one-leg Close links to, else from the
// voucher's own `open.*` (old two-section vouchers) — mirrors inputs.ts.
import { sql } from '@/lib/db';
import type { AssessmentListFilter } from '@/lib/damageBilling/assessmentSchemas';
import { EV_RETURN_TARGET_PCT } from '@/lib/damageBilling/evShortfall';
import type { AssessmentStatus } from '@/lib/damageBilling/types';
import { WARNING_LIGHTS_FIELD_KEY, WARNING_LIGHTS_ON } from '@/lib/vehicleVouchers/registry';
import { OPEN_VOUCHER_FIELD_KEY, RENTAL_LEG_TYPE_IDS, rentalLegOf } from '@/lib/vehicleVouchers/rentalLegs';
import { VOUCHER_NO_PREFIX } from '@/lib/vehicleVouchers/types';
import { intOrNull, iso, rows, strOrNull, type Row } from '@/server/vendorPortal/sqlRows';
import { CLOSE_SECTION_KEY, KEY_COUNT_DROPS, LIVE_VOUCHER_STATUSES, KEY_COUNT_ITEM, MISSING_ANSWERS, OPEN_SECTION_KEY, PRESENT_ANSWERS, RENTAL_VOUCHER_TYPES } from './inputs';
import { DamageBillingError } from './errors';
import { hasDamageBillingSchema } from './schema';

type Pool = { request: () => sql.Request };

export const ASSESS_PAGE_SIZE = 50;

export interface AssessListRow {
  conditionId: string;
  voucherId: number;
  plate: string;
  agreementNo: string | null;
  capturedAt: string | null;
  lockedAt: string | null;
  newMarks: number;
  fuelShortfallEighths: number | null;
  /** Battery % owed below the return target (evShortfallPct rule); ≤ 0 or null when none. */
  evShortfallPct: number | null;
  dirty: boolean;
  missingItems: boolean;
  warningLights: boolean;
  assessment: {
    id: string;
    ref: string;
    status: AssessmentStatus;
    total: number;
    needsManager: boolean;
    customerName: string | null;
    createdAt: string | null;
  } | null;
}

export interface AssessListPage {
  rows: AssessListRow[];
  total: number;
  page: number;
  pageSize: number;
  counts: { toAssess: number; needsManager: number; open: number };
}

const KEY = /^[A-Za-z][A-Za-z0-9]*$/;
/** JSON path for a voucher value key (`close.remoteKeySet`); keys come from the registry, never from input. */
function jsonPath(fieldKey: string, sectionKey: string = CLOSE_SECTION_KEY): string {
  if (!KEY.test(fieldKey)) throw new Error(`Bad voucher field key: ${fieldKey}`);
  return `'$."${sectionKey}.${fieldKey}"'`;
}

const DETAILS_SECTION_KEY = 'details';
const CLOSE_LEG_TYPE_IDS = RENTAL_LEG_TYPE_IDS.filter((id) => rentalLegOf(id) === 'close');
if (!/^[A-Z]+-$/.test(VOUCHER_NO_PREFIX)) throw new Error(`Bad voucher number prefix: ${VOUCHER_NO_PREFIX}`);

/** Statuses a linked Open joins in (constants; a VOID Open is no Open, D3). */
const LIVE_STATUS_SQL = LIVE_VOUCHER_STATUSES.map((st) => {
  if (!/^[A-Z]+$/.test(st)) throw new Error(`Bad voucher status: ${st}`);
  return `'${st}'`;
}).join(', ');

const jv = (fieldKey: string, sectionKey?: string) => `JSON_VALUE(j.fd, ${jsonPath(fieldKey, sectionKey)})`;
/** An Open-leg answer: the linked Open voucher's (one-leg Close), else the voucher's own (two-section). */
const openJv = (fieldKey: string) =>
  `COALESCE(JSON_VALUE(oj.fd, ${jsonPath(fieldKey, OPEN_SECTION_KEY)}), ${jv(fieldKey, OPEN_SECTION_KEY)})`;

interface Bound { types: string; closeTypes: string; missing: string; bind: (req: sql.Request) => void }

/** Voucher types + missing answers as bound parameters. */
function boundLists(): Bound {
  const binds: ((req: sql.Request) => void)[] = [];
  const types = RENTAL_VOUCHER_TYPES.map((t, i) => {
    binds.push((r) => r.input(`vt${i}`, sql.VarChar(50), t));
    return `@vt${i}`;
  });
  const closeTypes = CLOSE_LEG_TYPE_IDS.map((t, i) => {
    binds.push((r) => r.input(`cl${i}`, sql.VarChar(50), t));
    return `@cl${i}`;
  });
  // D3: an item hints only when Open recorded it present AND Close records it missing.
  const missing = Object.entries(MISSING_ANSWERS)
    .filter(([key, answers]) => answers.length > 0 && (PRESENT_ANSWERS[key]?.length ?? 0) > 0)
    .map(([key, answers], k) => {
      const missingParams = answers.map((a, i) => {
        binds.push((r) => r.input(`mi${k}_${i}`, sql.VarChar(20), a));
        return `@mi${k}_${i}`;
      });
      const presentParams = PRESENT_ANSWERS[key].map((a, i) => {
        binds.push((r) => r.input(`pi${k}_${i}`, sql.VarChar(20), a));
        return `@pi${k}_${i}`;
      });
      return `(${jv(key)} IN (${missingParams.join(', ')}) AND ${openJv(key)} IN (${presentParams.join(', ')}))`;
    });
  // Key count: Qty 2 at open and Qty 1 at close is a missing key (values from the registry, bound).
  const drops = KEY_COUNT_DROPS.map(([open, close], k) => {
    binds.push((r) => r.input(`kd${k}_o`, sql.VarChar(20), open), (r) => r.input(`kd${k}_c`, sql.VarChar(20), close));
    return `(${openJv(KEY_COUNT_ITEM)} = @kd${k}_o AND ${jv(KEY_COUNT_ITEM)} = @kd${k}_c)`;
  });
  missing.push(...drops);
  binds.push((r) => r.input('lights_on', sql.VarChar(10), WARNING_LIGHTS_ON));
  binds.push((r) => r.input('ev_target', sql.Int, EV_RETURN_TARGET_PCT));
  return {
    types: types.join(', '),
    closeTypes: closeTypes.join(', '),
    missing: missing.length ? missing.join(' OR ') : '1 = 0',
    bind: (req) => binds.forEach((b) => b(req)),
  };
}

function fromSql({ types, closeTypes, missing }: Bound): string {
  return `
  FROM fc_vehicle_conditions c
  JOIN fc_vehicle_voucher_forms v ON v.id = c.voucher_id
  LEFT JOIN fc_vehicle_conditions b ON b.id = c.baseline_condition_id
  LEFT JOIN fc_damage_assessments a ON a.condition_id = c.id
  CROSS APPLY (SELECT CASE WHEN ISJSON(v.form_data) = 1 THEN v.form_data END AS fd) j
  CROSS APPLY (SELECT LTRIM(RTRIM(${jv(OPEN_VOUCHER_FIELD_KEY, DETAILS_SECTION_KEY)})) AS open_no) lk
  LEFT JOIN fc_vehicle_voucher_forms ov
    ON v.voucher_type IN (${closeTypes}) AND lk.open_no LIKE '${VOUCHER_NO_PREFIX}[0-9]%'
    AND ov.id = TRY_CAST(SUBSTRING(lk.open_no, ${VOUCHER_NO_PREFIX.length + 1}, 20) AS INT) AND ov.voucher_type IN (${types}) AND ov.status IN (${LIVE_STATUS_SQL})
  CROSS APPLY (SELECT CASE WHEN ISJSON(ov.form_data) = 1 THEN ov.form_data END AS fd) oj
  OUTER APPLY (SELECT COUNT(*) AS new_marks FROM fc_vehicle_condition_marks m
               WHERE m.condition_id = c.id AND m.status = 'NEW') mk
  CROSS APPLY (SELECT
    CASE WHEN b.energy = 'FUEL' AND c.energy = 'FUEL' THEN b.fuel_eighths - c.fuel_eighths END AS fuel_short,
    CASE WHEN c.energy = 'EV' AND b.id IS NOT NULL THEN (CASE WHEN b.energy = 'EV' AND b.battery_pct < @ev_target THEN b.battery_pct ELSE @ev_target END) - c.battery_pct END AS ev_short,
    CASE WHEN c.cleanliness = 'DIRTY' OR ${jv('cleanliness')} = 'No' THEN 1 ELSE 0 END AS dirty,
    CASE WHEN ${missing} THEN 1 ELSE 0 END AS missing_items,
    CASE WHEN ${jv(WARNING_LIGHTS_FIELD_KEY)} = @lights_on THEN 1 ELSE 0 END AS warning_lights) f
  WHERE c.role = 'CHECK_IN' AND c.section_key = '${CLOSE_SECTION_KEY}' AND c.locked_at IS NOT NULL
    AND v.voucher_type IN (${types})
    AND (a.id IS NOT NULL OR mk.new_marks > 0 OR f.fuel_short > 0 OR f.ev_short > 0
         OR f.dirty = 1 OR f.missing_items = 1 OR f.warning_lights = 1)`;
}

const FILTER_SQL: Record<AssessmentListFilter, string> = {
  'to-assess': 'AND a.id IS NULL',
  'needs-manager': `AND a.status = 'PENDING_MANAGER'`,
  open: `AND a.status IN ('DRAFT', 'PENDING_MANAGER', 'READY')`,
  all: '',
};

function mapRow(r: Row): AssessListRow {
  return {
    conditionId: String(r.condition_id),
    voucherId: Number(r.voucher_id),
    plate: String(r.vehicle_number ?? ''),
    agreementNo: strOrNull(r.agreement_no),
    capturedAt: iso(r.captured_at),
    lockedAt: iso(r.locked_at),
    newMarks: Number(r.new_marks) || 0,
    fuelShortfallEighths: intOrNull(r.fuel_short),
    evShortfallPct: intOrNull(r.ev_short),
    dirty: Number(r.dirty) === 1,
    missingItems: Number(r.missing_items) === 1,
    warningLights: Number(r.warning_lights) === 1,
    assessment: r.assessment_id == null ? null : {
      id: String(r.assessment_id),
      ref: String(r.ref),
      status: String(r.status) as AssessmentStatus,
      total: Math.round(Number(r.total ?? 0) * 100) / 100,
      needsManager: Boolean(r.needs_manager),
      customerName: strOrNull(r.customer_name),
      createdAt: iso(r.created_at),
    },
  };
}

export async function listToAssess(pool: Pool, q: { filter: AssessmentListFilter; page: number }): Promise<AssessListPage> {
  if (!(await hasDamageBillingSchema(pool))) throw new DamageBillingError('NOT_READY', 'Damage billing is not set up yet');
  const exec = () => pool.request();
  const lists = boundLists();
  const from = fromSql(lists);
  const listReq = exec()
    .input('offset', sql.Int, (q.page - 1) * ASSESS_PAGE_SIZE)
    .input('page_size', sql.Int, ASSESS_PAGE_SIZE);
  lists.bind(listReq);
  const countReq = exec();
  lists.bind(countReq);
  const [data, counts] = await Promise.all([
    listReq.query(`
      SELECT c.id AS condition_id, c.voucher_id, c.vehicle_number, c.agreement_no, c.captured_at, c.locked_at,
             mk.new_marks, f.fuel_short, f.ev_short, f.dirty, f.missing_items, f.warning_lights,
             a.id AS assessment_id, a.ref, a.status, a.total, a.needs_manager, a.customer_name, a.created_at,
             COUNT(*) OVER () AS total_count
      ${from} ${FILTER_SQL[q.filter]}
      ORDER BY c.locked_at DESC, c.id DESC
      OFFSET @offset ROWS FETCH NEXT @page_size ROWS ONLY`),
    countReq.query(`
      SELECT SUM(CASE WHEN a.id IS NULL THEN 1 ELSE 0 END) AS to_assess,
             SUM(CASE WHEN a.status = 'PENDING_MANAGER' THEN 1 ELSE 0 END) AS needs_manager,
             SUM(CASE WHEN a.status IN ('DRAFT', 'PENDING_MANAGER', 'READY') THEN 1 ELSE 0 END) AS open_count
      ${from}`),
  ]);
  const page = rows(data);
  const c = rows(counts)[0] ?? {};
  return {
    rows: page.map(mapRow),
    total: page.length ? Number(page[0].total_count) : 0,
    page: q.page,
    pageSize: ASSESS_PAGE_SIZE,
    counts: { toAssess: Number(c.to_assess) || 0, needsManager: Number(c.needs_manager) || 0, open: Number(c.open_count) || 0 },
  };
}
