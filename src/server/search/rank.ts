// Global search — pure term/ranking helpers. No I/O; unit-tested on its own.
import { sql } from '@/lib/db';
import { escapeLike } from '@/lib/vehicleLocate';
import { normalizePlate } from '@/server/vehicleHistory/util';
import { normalizeSearchQuery, type SearchMatch } from '@/lib/search/constants';

export { normalizePlate };

/** NFKC, whitespace collapsed, trimmed — the same as the zod transform. */
export function normalizeTerm(raw: string): string {
  return normalizeSearchQuery(raw);
}

const VISIT_SUFFIX_RE = /^(CRSVC|CRBD|CRRTL|CRSR)(\d+)-\d{1,3}$/;

/** A mobile visit ref `CRSVC00184-03` searches as its job ref `CRSVC00184`. */
export function stripVisitSuffix(ref: string): string {
  const m = VISIT_SUFFIX_RE.exec(ref);
  return m ? `${m[1]}${m[2]}` : ref;
}

export interface LikePatterns {
  exact: string;
  prefix: string;
  contains: string;
}

/** Bracket-escaped LIKE patterns, so a typed `%`, `_` or `[` matches literally. */
export function likePatterns(term: string): LikePatterns {
  const escaped = escapeLike(term);
  return { exact: term, prefix: `${escaped}%`, contains: `%${escaped}%` };
}

/** Wide enough for a 64-char term whose every character is bracket-escaped
 *  (×3) plus two `%`, so a pattern is never truncated on bind. */
export const SEARCH_PARAM_LEN = 200;

type SqlType = ReturnType<typeof sql.VarChar>;

/**
 * Parameter type for a `fc_*` text column whose declared type is not in the
 * repo (no DDL for fc_detailing_jobs / fc_customers / fc_fleet_listing).
 *
 * A VARCHAR parameter is sargable against both VARCHAR and NVARCHAR columns
 * (the parameter is widened, never the column), so ASCII terms bind as
 * VARCHAR. A non-ASCII term would be lossy as VARCHAR, so it binds as
 * NVARCHAR and stays correct; at worst that converts a VARCHAR column and
 * scans, still under TOP.
 */
export function textParamType(value: string): SqlType {
  return /^[\x20-\x7E]*$/.test(value) ? sql.VarChar(SEARCH_PARAM_LEN) : sql.NVarChar(SEARCH_PARAM_LEN);
}

/** Minimal request surface the search queries use (mssql Request). */
export interface SearchRequest {
  input(name: string, type: unknown, value: unknown): SearchRequest;
  query<T>(text: string): Promise<{ recordset: T[] }>;
}

/**
 * Bind `values` as @<prefix>0..n and return the `NOT IN (...)` predicate, or
 * '' when there is nothing to exclude. Names come from the fixed prefix and
 * an index only; every value is a parameter.
 */
export function bindExclusions(
  req: SearchRequest, column: string, prefix: string, values: readonly string[], type: (v: string) => unknown,
): string {
  if (values.length === 0) return '';
  const names = values.map((v, i) => {
    const name = `${prefix}${i}`;
    req.input(name, type(v), v);
    return `@${name}`;
  });
  return ` AND ${column} NOT IN (${names.join(', ')})`;
}

/** match_rank → match per entity (index = rank). */
export const VEHICLE_MATCH: readonly SearchMatch[] = ['exact', 'prefix', 'contains'];
export const JOB_MATCH: readonly SearchMatch[] = ['exact', 'exact', 'prefix', 'contains'];
export const CUSTOMER_MATCH: readonly SearchMatch[] = ['exact', 'exact', 'prefix', 'prefix', 'contains'];

export function matchOf(table: readonly SearchMatch[], rank: unknown): SearchMatch {
  const n = Number(rank);
  return table[Number.isInteger(n) && n >= 0 && n < table.length ? n : table.length - 1];
}

export interface VehicleRow {
  plate: string;
  model: string | null;
  customer_name: string | null;
  match_rank: number;
}

export interface MergedVehicle extends VehicleRow {
  /** fc_fleet_listing.customer_name — decides the Fleet tab (IDLE). */
  listingCustomer: string | null;
}

/**
 * Merge the two vehicle masters: one row per plate, canonical model/customer
 * win and the legacy listing fills nulls; the best (lowest) rank wins; sorted
 * by (rank, plate) and sliced to `take`.
 */
export function mergeVehicles(
  canonical: readonly VehicleRow[], legacy: readonly VehicleRow[], take: number,
): MergedVehicle[] {
  const byPlate = new Map<string, MergedVehicle>();
  for (const r of canonical) {
    const prev = byPlate.get(r.plate);
    byPlate.set(r.plate, {
      plate: r.plate,
      model: prev?.model ?? r.model,
      customer_name: prev?.customer_name ?? r.customer_name,
      match_rank: Math.min(prev?.match_rank ?? Infinity, Number(r.match_rank)),
      listingCustomer: prev?.listingCustomer ?? null,
    });
  }
  for (const r of legacy) {
    const prev = byPlate.get(r.plate);
    byPlate.set(r.plate, {
      plate: r.plate,
      model: prev?.model ?? r.model,
      customer_name: prev?.customer_name ?? r.customer_name,
      match_rank: Math.min(prev?.match_rank ?? Infinity, Number(r.match_rank)),
      listingCustomer: prev?.listingCustomer ?? r.customer_name,
    });
  }
  return [...byPlate.values()]
    .sort((a, b) => a.match_rank - b.match_rank || (a.plate < b.plate ? -1 : a.plate > b.plate ? 1 : 0))
    .slice(0, take);
}

/** Drop empty chips and cap at three. */
export function chips(values: readonly (string | undefined | null)[]): string[] {
  return values.filter((v): v is string => typeof v === 'string' && v.trim() !== '').slice(0, 3);
}
