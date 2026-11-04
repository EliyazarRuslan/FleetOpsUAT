// Global search — vehicles by plate across the dual vehicle master.
//
// Which masters are read depends on what the user may already see:
//   - vehicle-history viewers: both masters (as /api/vehicle-history/suggest)
//   - fleet-listing only: fc_fleet_listing only (as /api/fleet), so a plate
//     that exists only in the canonical master never leaks to them.
import { getReadPool, sql } from '@/lib/db';
import { SEARCH_CONTAINS_MIN_CHARS, SEARCH_MIN_CHARS, type SearchHit } from '@/lib/search/constants';
import type { SearchAccess } from './access';
import {
  bindExclusions, chips, likePatterns, matchOf, mergeVehicles, normalizePlate, SEARCH_PARAM_LEN, textParamType,
  VEHICLE_MATCH, type MergedVehicle, type SearchRequest, type VehicleRow,
} from './rank';
import type { EntityResult } from './types';

/** vehicles.vehicle_number is NVARCHAR(50) (prisma/schema.prisma). The
 *  parameter stays NVARCHAR (sargable) but is sized for the escaped LIKE
 *  patterns, which can be far longer than 50 characters. */
const canonicalType = () => sql.NVarChar(SEARCH_PARAM_LEN);

interface Master {
  name: 'canonical' | 'legacy';
  table: 'vehicles' | 'fc_fleet_listing';
  column: 'vehicle_number' | 'vehicle_no';
  type: (value: string) => unknown;
}

const CANONICAL: Master = { name: 'canonical', table: 'vehicles', column: 'vehicle_number', type: canonicalType };
const LEGACY: Master = { name: 'legacy', table: 'fc_fleet_listing', column: 'vehicle_no', type: textParamType };

type Pool = { request(): SearchRequest };

function phaseA(pool: Pool, m: Master, plate: string, take: number): Promise<{ recordset: VehicleRow[] }> {
  const p = likePatterns(plate);
  return pool.request()
    .input('take', sql.Int, take)
    .input('exact', m.type(p.exact), p.exact)
    .input('prefix', m.type(p.prefix), p.prefix)
    .query<VehicleRow>(`
      SELECT TOP (@take) ${m.column} AS plate, model, customer_name,
        CASE WHEN ${m.column} = @exact THEN 0 ELSE 1 END AS match_rank
      FROM ${m.table}
      WHERE ${m.column} LIKE @prefix
      ORDER BY match_rank, ${m.column}
    `);
}

function phaseB(pool: Pool, m: Master, plate: string, take: number, exclude: readonly string[]) {
  const p = likePatterns(plate);
  const req = pool.request()
    .input('take', sql.Int, take)
    .input('contains', m.type(p.contains), p.contains);
  const notIn = bindExclusions(req, m.column, 'ex', exclude, m.type);
  return req.query<VehicleRow>(`
    SELECT TOP (@take) ${m.column} AS plate, model, customer_name, 2 AS match_rank
    FROM ${m.table}
    WHERE ${m.column} LIKE @contains${notIn}
    ORDER BY ${m.column}
  `);
}

function mastersFor(access: SearchAccess): Master[] {
  if (access.vehicleHistory) return [CANONICAL, LEGACY];
  return access.fleetListing ? [LEGACY] : [];
}

/** Run one phase on each master; a rejected master is logged and skipped. */
async function runPhase(
  masters: Master[], run: (m: Master) => Promise<{ recordset: VehicleRow[] }>,
): Promise<{ canonical: VehicleRow[]; legacy: VehicleRow[]; allFailed: boolean }> {
  const settled = await Promise.allSettled(masters.map(run));
  const out = { canonical: [] as VehicleRow[], legacy: [] as VehicleRow[], allFailed: true };
  settled.forEach((s, i) => {
    const m = masters[i];
    if (s.status === 'rejected') {
      console.error(`[search] vehicle ${m.name} master failed:`, s.reason);
      return;
    }
    out.allFailed = false;
    out[m.name] = s.value.recordset;
  });
  return out;
}

export function vehicleHref(v: Pick<MergedVehicle, 'plate' | 'listingCustomer' | 'customer_name'>, access: SearchAccess): string {
  if (access.vehicleHistory) return `/vehicle-history?${new URLSearchParams({ vehicle: v.plate })}`;
  // The Fleet Listing tab hides IDLE vehicles; they live on the Idle tab.
  const listingCustomer = (v.listingCustomer ?? v.customer_name ?? '').trim().toUpperCase();
  const tab = listingCustomer === 'IDLE' ? 'idle-vehicle' : 'fleet-listing';
  return `/fleet?${new URLSearchParams({ tab, q: v.plate })}`;
}

function toHit(v: MergedVehicle, access: SearchAccess): SearchHit {
  return {
    entity: 'vehicle',
    id: v.plate,
    primary: v.plate,
    secondary: chips([v.model, v.customer_name]),
    href: vehicleHref(v, access),
    match: matchOf(VEHICLE_MATCH, v.match_rank),
  };
}

export async function searchVehicles(term: string, take: number, access: SearchAccess): Promise<EntityResult> {
  const masters = mastersFor(access);
  const plate = normalizePlate(term);
  if (masters.length === 0 || plate.length < SEARCH_MIN_CHARS) return { hits: [], truncated: false };

  const pool = (await getReadPool()) as unknown as Pool;
  const want = take + 1; // one extra row proves truncation

  const a = await runPhase(masters, (m) => phaseA(pool, m, plate, want));
  if (a.allFailed) throw new Error('every vehicle master failed');
  let canonical = a.canonical;
  let legacy = a.legacy;
  let merged = mergeVehicles(canonical, legacy, want);

  if (plate.length >= SEARCH_CONTAINS_MIN_CHARS && merged.length < want) {
    const found = merged.map((v) => v.plate);
    const b = await runPhase(masters, (m) => phaseB(pool, m, plate, want - merged.length, found));
    canonical = [...canonical, ...b.canonical];
    legacy = [...legacy, ...b.legacy];
    merged = mergeVehicles(canonical, legacy, want);
  }

  return {
    hits: merged.slice(0, take).map((v) => toHit(v, access)),
    truncated: merged.length > take,
  };
}
