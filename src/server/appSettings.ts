// System-wide settings (one value per key for the whole deployment — not per
// user; per-user UI state lives in fc_user_preferences). Keys are a closed
// registry; values are stored as JSON text in fc_app_settings, created by
// scripts/add-vendor-portal.ts. While the table is absent every read returns
// the default and writes are refused.
import { getPool, getReadPool, sql } from '@/lib/db';
import { DEFAULT_PRICE_NEEDED_MANAGER_THRESHOLD } from '@/lib/damageBilling/adjustments';
import { DEFAULT_GST_RATE } from '@/lib/damageBilling/engine';
import { DEFAULT_TREAD_REPLACE_MM, DEFAULT_TYRE_MAX_AGE_YEARS, ENFORCEMENT_MODES } from '@/lib/preopen/types';

export const APP_SETTINGS = {
  /** Staff may still mint legacy login-less /q/<token> quotation links. */
  'quotation.legacy_link_enabled': { default: true },
} as const satisfies Record<string, { default: boolean }>;

export type BooleanSettingKey = keyof typeof APP_SETTINGS;

/** Numeric settings: a stored value outside [min, max] reads as the default. */
export const NUMBER_SETTINGS = {
  /** GST on damage settlements (spec 2026-10-26 §2 decision 3). No editor yet — set in SQL. */
  'damage_billing.gst_rate': { default: DEFAULT_GST_RATE, min: 0, max: 1 },
  /** Pricing a "price needed" line above this (SGD, pre-GST) needs a manager (user decision D2, 2026-11-02). No editor — set in SQL. */
  'damage_billing.price_needed_manager_threshold': { default: DEFAULT_PRICE_NEEDED_MANAGER_THRESHOLD, min: 0, max: 100_000 },
  /** Pre-open: a tyre older than this (years from its DOT week) is flagged for replacement. */
  'preopen.tyre_max_age_years': { default: DEFAULT_TYRE_MAX_AGE_YEARS, min: 1, max: 20 },
  /** Pre-open: tread below this (mm) is flagged for replacement (strict '<', see tyreFlags); never below the legal 1.6 mm. */
  'preopen.tread_replace_mm': { default: DEFAULT_TREAD_REPLACE_MM, min: 1.6, max: 10 },
} as const satisfies Record<string, { default: number; min: number; max: number }>;

export type NumberSettingKey = keyof typeof NUMBER_SETTINGS;

/** Enum settings: a stored value outside `values` reads as the default. */
export const ENUM_SETTINGS = {
  /** Pre-open hold on rental handovers (user decision E2, 2026-11-04): warn by default. */
  'preopen.enforcement': { default: 'warn', values: ENFORCEMENT_MODES },
} as const satisfies Record<string, { default: string; values: readonly string[] }>;

export type EnumSettingKey = keyof typeof ENUM_SETTINGS;
export type EnumSettingValue<K extends EnumSettingKey> = (typeof ENUM_SETTINGS)[K]['values'][number];

export class AppSettingsUnavailable extends Error {
  readonly status = 503;
  constructor() {
    super('Settings storage is not set up yet');
    this.name = 'AppSettingsUnavailable';
  }
}

const READ_SQL = `
  IF OBJECT_ID('fc_app_settings') IS NULL SELECT CAST(NULL AS NVARCHAR(400)) AS value
  ELSE SELECT value FROM fc_app_settings WHERE setting_key = @key
`;

export async function getBooleanSetting(key: BooleanSettingKey): Promise<boolean> {
  const fallback = APP_SETTINGS[key].default;
  const pool = await getReadPool();
  const r = await pool.request().input('key', sql.NVarChar(100), key).query(READ_SQL);
  const raw = (r.recordset as { value?: unknown }[] | undefined)?.[0]?.value;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  return fallback;
}

export async function getNumberSetting(key: NumberSettingKey): Promise<number> {
  const { default: fallback, min, max } = NUMBER_SETTINGS[key];
  const pool = await getReadPool();
  const r = await pool.request().input('key', sql.NVarChar(100), key).query(READ_SQL);
  const raw = (r.recordset as { value?: unknown }[] | undefined)?.[0]?.value;
  const n = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : Number.NaN;
  return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
}

export async function getEnumSetting<K extends EnumSettingKey>(key: K): Promise<EnumSettingValue<K>> {
  const { default: fallback, values } = ENUM_SETTINGS[key];
  const pool = await getReadPool();
  const r = await pool.request().input('key', sql.NVarChar(100), key).query(READ_SQL);
  const raw = (r.recordset as { value?: unknown }[] | undefined)?.[0]?.value;
  const allowed: readonly string[] = values;
  return typeof raw === 'string' && allowed.includes(raw) ? (raw as EnumSettingValue<K>) : fallback;
}

const WRITE_SQL = `
  IF OBJECT_ID('fc_app_settings') IS NULL SELECT 0 AS ok
  ELSE BEGIN
    MERGE fc_app_settings WITH (HOLDLOCK) AS t
    USING (SELECT @key AS setting_key) AS s ON t.setting_key = s.setting_key
    WHEN MATCHED THEN UPDATE SET value = @value, updated_by = @userId, updated_at = GETDATE()
    WHEN NOT MATCHED THEN INSERT (setting_key, value, updated_by) VALUES (@key, @value, @userId);
    SELECT 1 AS ok;
  END
`;

async function writeSetting(key: string, value: string, userId: number): Promise<void> {
  const pool = await getPool();
  const r = await pool
    .request()
    .input('key', sql.NVarChar(100), key)
    .input('value', sql.NVarChar(400), value)
    .input('userId', sql.Int, userId)
    .query(WRITE_SQL);
  const ok = Number((r.recordset as { ok?: unknown }[] | undefined)?.[0]?.ok);
  if (ok !== 1) throw new AppSettingsUnavailable();
}

export async function setBooleanSetting(key: BooleanSettingKey, value: boolean, userId: number): Promise<void> {
  await writeSetting(key, value ? 'true' : 'false', userId);
}

/** Refuses a non-finite or out-of-range value with a RangeError before touching the pool. */
export async function setNumberSetting(key: NumberSettingKey, value: number, userId: number): Promise<void> {
  const { min, max } = NUMBER_SETTINGS[key];
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new RangeError(`${key} must be between ${min} and ${max}`);
  }
  await writeSetting(key, String(value), userId);
}

/** Refuses a value outside the key's list with a RangeError before touching the pool. */
export async function setEnumSetting<K extends EnumSettingKey>(
  key: K,
  value: EnumSettingValue<K>,
  userId: number,
): Promise<void> {
  const allowed: readonly string[] = ENUM_SETTINGS[key].values;
  if (!allowed.includes(value)) {
    throw new RangeError(`${key} must be one of ${allowed.join(', ')}`);
  }
  await writeSetting(key, value, userId);
}
