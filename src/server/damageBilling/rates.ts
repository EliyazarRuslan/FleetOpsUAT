// Rate card store (spec 2026-10-26 §2 decision 2, §5). Every read and write
// waits for hasDamageBillingSchema(); until then callers get a not-ready
// state instead of a SQL error. Seeding only ever inserts missing codes, so
// ops edits to an existing row always win over DEFAULT_RATES.
import { sql } from '@/lib/db';
import { DEFAULT_RATES } from '@/lib/damageBilling/defaultRates';
import type { RateCategory, RatePriceTable, RateRow, RateUnit } from '@/lib/damageBilling/engineTypes';
import { isValidRate } from '@/lib/damageBilling/rateCard';
import { logRowDiffAudit } from '@/server/audit';
import { hasDamageBillingSchema } from './schema';

type Executor = { request: () => sql.Request };
type Actor = { userId: number; email: string; fullName?: string };

export type RateCardResult = { ready: false } | { ready: true; rates: RateRow[] };

export interface RatePatch {
  rate: number | null;
  active: boolean;
  label?: string;
}

export type UpdateRateResult =
  | { status: 'not_ready' }
  | { status: 'not_found' }
  | { status: 'ok'; rate: RateRow };

interface DbRateRow {
  code: string;
  category: string;
  price_table: string;
  label: string;
  unit: string;
  rate: number | string | null;
  band_min: number | null;
  band_max: number | null;
  active: boolean | number;
  sort: number;
}

const COLUMNS = 'code, category, price_table, label, unit, rate, band_min, band_max, active, sort';

function toRateRow(r: DbRateRow): RateRow {
  return {
    code: r.code,
    category: r.category as RateCategory,
    priceTable: r.price_table as RatePriceTable,
    label: r.label,
    unit: r.unit as RateUnit,
    rate: r.rate == null ? null : Number(r.rate),
    ...(r.band_min != null ? { bandMin: Number(r.band_min) } : {}),
    ...(r.band_max != null ? { bandMax: Number(r.band_max) } : {}),
    sort: Number(r.sort),
    active: Boolean(r.active),
  };
}

export async function listRates(pool: Executor): Promise<RateCardResult> {
  if (!(await hasDamageBillingSchema(pool))) return { ready: false };
  const r = await pool.request().query<DbRateRow>(`SELECT ${COLUMNS} FROM fc_damage_rates ORDER BY sort, code`);
  return { ready: true, rates: r.recordset.map(toRateRow) };
}

const AUDIT_FIELDS: Record<string, string> = { rate: 'Rate (pre-GST)', active: 'Active', label: 'Label' };

/**
 * Update one row by code in a single statement; OUTPUT deleted.* gives the old
 * values for the audit without a second read. `label` omitted keeps the
 * stored label. Throws RangeError on an invalid rate (callers validate first).
 */
export async function updateRate(pool: Executor, code: string, patch: RatePatch, actor: Actor): Promise<UpdateRateResult> {
  if (patch.rate !== null && !isValidRate(patch.rate)) throw new RangeError('Rate must be 0–100000 with at most 2 decimals');
  if (!(await hasDamageBillingSchema(pool))) return { status: 'not_ready' };
  const r = await pool.request()
    .input('code', sql.VarChar(60), code)
    .input('rate', sql.Decimal(12, 2), patch.rate)
    .input('active', sql.Bit, patch.active)
    .input('label', sql.NVarChar(200), patch.label ?? null)
    .input('userId', sql.Int, actor.userId)
    .query<DbRateRow & { old_rate: number | string | null; old_active: boolean | number; old_label: string }>(`
      UPDATE fc_damage_rates
      SET rate = @rate, active = @active, label = COALESCE(@label, label),
          updated_by_user_id = @userId, updated_at = GETDATE()
      OUTPUT deleted.rate AS old_rate, deleted.active AS old_active, deleted.label AS old_label,
             ${COLUMNS.split(', ').map((c) => `inserted.${c}`).join(', ')}
      WHERE code = @code`);
  const row = r.recordset[0];
  if (!row) return { status: 'not_found' };
  const before = { rate: row.old_rate == null ? null : Number(row.old_rate), active: Boolean(row.old_active), label: row.old_label };
  const changed = { rate: patch.rate, active: patch.active, ...(patch.label !== undefined ? { label: patch.label } : {}) };
  await logRowDiffAudit(actor, 'settings', 'fc_damage_rates', code, changed, before, AUDIT_FIELDS);
  return { status: 'ok', rate: toRateRow(row) };
}

/** DEFAULT_RATES codes not yet in fc_damage_rates (all of them while the table is absent). */
export async function missingRateCodes(pool: Executor): Promise<string[]> {
  const r = await pool.request().query<{ code: string }>(`
    IF OBJECT_ID('fc_damage_rates') IS NULL SELECT CAST(NULL AS VARCHAR(60)) AS code WHERE 1 = 0
    ELSE SELECT code FROM fc_damage_rates`);
  const stored = new Set(r.recordset.map((row) => row.code));
  return DEFAULT_RATES.filter((d) => !stored.has(d.code)).map((d) => d.code);
}

const INSERT_SQL = `
  IF NOT EXISTS (SELECT 1 FROM fc_damage_rates WHERE code = @code)
  INSERT INTO fc_damage_rates (code, category, price_table, label, unit, rate, band_min, band_max, sort)
  VALUES (@code, @category, @priceTable, @label, @unit, @rate, @bandMin, @bandMax, @sort)`;

/** Insert every missing default row; returns the codes actually inserted. */
export async function seedMissingRates(pool: Executor): Promise<string[]> {
  const missing = new Set(await missingRateCodes(pool));
  const inserted: string[] = [];
  for (const d of DEFAULT_RATES.filter((row) => missing.has(row.code))) {
    const r = await pool.request()
      .input('code', sql.VarChar(60), d.code)
      .input('category', sql.VarChar(16), d.category)
      .input('priceTable', sql.VarChar(12), d.priceTable)
      .input('label', sql.NVarChar(200), d.label)
      .input('unit', sql.VarChar(12), d.unit)
      .input('rate', sql.Decimal(12, 2), d.rate)
      .input('bandMin', sql.Int, d.bandMin ?? null)
      .input('bandMax', sql.Int, d.bandMax ?? null)
      .input('sort', sql.Int, d.sort)
      .query(INSERT_SQL);
    if ((r.rowsAffected[0] ?? 0) > 0) inserted.push(d.code);
  }
  return inserted;
}
