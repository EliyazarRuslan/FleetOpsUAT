// Vehicle History — shared helpers every source leans on.
import type { VehicleTimelineEvent } from './types';

/**
 * Per-source row ceiling.
 *
 * The widening slice schedule ends with a span reaching back to the epoch, so
 * an unbounded source query can materialise a vehicle's entire recorded life
 * in one go. Every source therefore takes its newest {@link ROW_CAP} rows.
 * Newest-first truncation matches how the timeline is read; the cap is far
 * above any real vehicle's history.
 */
export const ROW_CAP = 2000;

/**
 * Rows from a result set, tolerating the absent one.
 *
 * A batch guarded by `IF OBJECT_ID(...) IS NOT NULL` returns NO recordset when
 * the table is missing, but mssql types `recordset` as always present — so
 * this guard is invisible to the compiler and reads as dead code without a
 * named helper.
 */
export function rowsOf<T>(result: { recordset?: readonly T[] }): readonly T[] {
  return result.recordset ?? [];
}

/** Plates are stored upper-case and unpadded across both vehicle masters. */
export function normalizePlate(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

/** MSSQL hands back Date for DATETIME2 and string for the NVARCHAR date
 *  columns the legacy sheets left behind. Anything unparseable → null, so a
 *  junk cell drops one event instead of poisoning the sort. */
export function toIso(value: unknown): string | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }
  return null;
}

/** Only same-origin upload paths reach the client. Blocks `javascript:`,
 *  `data:` and off-site absolute URLs from being rendered as <img src>/<a
 *  href> — see AGENTS.md "Stored file URLs must match ^/uploads/". Mobile
 *  saves write `/api/uploads/…`, older rows `/uploads/…`; both are ours. */
export function isSafePhotoUrl(url: unknown): url is string {
  return typeof url === 'string' && /^\/(api\/)?uploads\/[\w./-]+$/.test(url);
}

export function safePhotos(urls: readonly unknown[]): string[] | undefined {
  const clean = [...new Set(urls.filter(isSafePhotoUrl))];
  return clean.length > 0 ? clean : undefined;
}

/** Trim to a single readable line — detail lines sit in one row of the UI. */
export function oneLine(value: unknown, max = 200): string | undefined {
  if (value === null || value === undefined) return undefined;
  // Dates reach meta straight off a DATETIME2 column; render them the same way
  // every other timestamp on the wire is rendered rather than as a locale
  // string that would differ between the server and the reader.
  const raw = value instanceof Date ? (toIso(value) ?? '') : String(value);
  const text = raw.replace(/\s+/g, ' ').trim();
  if (text === '') return undefined;
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** Join the non-empty parts of a detail line with a middot separator. */
export function detailLine(...parts: (string | null | undefined)[]): string | undefined {
  const kept = parts.map((p) => oneLine(p)).filter((p): p is string => p !== undefined);
  return kept.length > 0 ? kept.join(' · ') : undefined;
}

/** Drop empty values so the expanded row never renders a blank label. */
export function metaOf(entries: Record<string, unknown>): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  for (const [label, value] of Object.entries(entries)) {
    const text = oneLine(value);
    if (text !== undefined) out[label] = text;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Build an event, dropping it when it has no usable timestamp.
 *
 * Every source funnels through this: an undated row (legacy sheet import with
 * a blank date cell) cannot be placed on a timeline or addressed by a cursor,
 * so it is skipped rather than silently sorted to the epoch.
 */
export function event(
  at: unknown,
  fields: Omit<VehicleTimelineEvent, 'at'>,
): VehicleTimelineEvent | null {
  const iso = toIso(at);
  return iso === null ? null : { ...fields, at: iso };
}

/** Collect the non-null results of {@link event}. */
export function compact(events: readonly (VehicleTimelineEvent | null)[]): VehicleTimelineEvent[] {
  return events.filter((e): e is VehicleTimelineEvent => e !== null);
}
