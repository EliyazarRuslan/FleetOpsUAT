// Row helpers shared by the vendor-portal SQL modules: recordset access and
// the null-tolerant column coercions every reader needs.

export type Row = Record<string, unknown>;

/** The recordset of an mssql result, or [] when there is none. */
export const rows = (r: { recordset?: unknown }): Row[] => (r.recordset as Row[] | undefined) ?? [];

/** null for null / blank, else the value as a string (untrimmed). */
export const strOrNull = (v: unknown): string | null => (v == null || String(v).trim() === '' ? null : String(v));

/** null for null / blank, else the trimmed string. */
export const trimmedOrNull = (v: unknown): string | null => (v == null || String(v).trim() === '' ? null : String(v).trim());

/** ISO timestamp, or null for null / blank / unparseable. */
export const iso = (v: unknown): string | null => {
  if (v == null || v === '') return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

/** Integer, or null for null / non-integers. */
export const intOrNull = (v: unknown): number | null => {
  const n = Number(v);
  return v == null || !Number.isInteger(n) ? null : n;
};

/** Number, 0 when null / not a number. */
export const num = (v: unknown): number => Number(v) || 0;
