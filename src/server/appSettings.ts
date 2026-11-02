// System-wide settings (one value per key for the whole deployment — not per
// user; per-user UI state lives in fc_user_preferences). Keys are a closed
// registry; values are stored as JSON text in fc_app_settings, created by
// scripts/add-vendor-portal.ts. While the table is absent every read returns
// the default and writes are refused.
import { getPool, getReadPool, sql } from '@/lib/db';
import { DEFAULT_PRICE_NEEDED_MANAGER_THRESHOLD } from '@/lib/damageBilling/adjustments';
import { DEFAULT_GST_RATE } from '@/lib/damageBilling/engine';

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
} as const satisfies Record<string, { default: number; min: number; max: number }>;

export type NumberSettingKey = keyof typeof NUMBER_SETTINGS;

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

export async function setBooleanSetting(key: BooleanSettingKey, value: boolean, userId: number): Promise<void> {
  const pool = await getPool();
  const r = await pool
    .request()
    .input('key', sql.NVarChar(100), key)
    .input('value', sql.NVarChar(400), value ? 'true' : 'false')
    .input('userId', sql.Int, userId)
    .query(WRITE_SQL);
  const ok = Number((r.recordset as { ok?: unknown }[] | undefined)?.[0]?.ok);
  if (ok !== 1) throw new AppSettingsUnavailable();
}
