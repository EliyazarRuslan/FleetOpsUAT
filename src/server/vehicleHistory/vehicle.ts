// Vehicle History — plate resolution against BOTH vehicle masters.
//
// FleetOps keeps two: `vehicles` (canonical, Prisma, cuid-keyed) and the
// legacy `fc_fleet_listing` (plate-keyed sheet import). A plate can live in
// either, both, or — for a decommissioned vehicle — neither while its history
// rows survive. Resolution therefore never fails: an unknown plate yields a
// null summary and a ref with no cuid, and the plate-keyed sources still run.
// See docs/fleet-cascade-map.md.
import { getReadPool, sql } from '@/lib/db';
import type { VehicleRef, VehicleSummary, VehicleSuggestion } from './types';
import { normalizePlate } from './util';

/** Neutralise LIKE metacharacters in user input; pair with ESCAPE '\'. */
function escapeLike(value: string): string {
  return value.replace(/[\\%_[\]]/g, (ch) => `\\${ch}`);
}

interface CanonicalRow {
  id: string;
  vehicle_number: string;
  model: string | null;
  cce_owner: string | null;
  customer_name: string | null;
  status_code: string | null;
}

interface LegacyRow {
  vehicle_no: string;
  model: string | null;
  cce_customer: string | null;
  customer_name: string | null;
}

export interface ResolvedVehicle {
  ref: VehicleRef;
  summary: VehicleSummary | null;
}

/**
 * Look a plate up in both masters and merge them into one header.
 *
 * The canonical row wins field by field, with the legacy listing filling any
 * gap — the sheet import often carries a company/CCE the Fabric sync doesn't.
 */
export async function resolveVehicle(plate: string): Promise<ResolvedVehicle> {
  const vehicleNumber = normalizePlate(plate);
  const pool = await getReadPool();

  // Settled, not all: one unreachable master must not 500 the timeline. Every
  // plate-keyed source (accidents, inspections, LTA, detailing, edits) needs
  // only the normalised plate, which we already have — losing the canonical
  // master costs the cuid-keyed sources and the header, nothing more.
  const [canonical, legacy] = await Promise.allSettled([
    pool.request()
      .input('plate', sql.NVarChar(50), vehicleNumber)
      .query<CanonicalRow>(`
        SELECT TOP 1 v.id, v.vehicle_number, v.model, v.cce_owner, v.customer_name,
               (SELECT TOP 1 s.code FROM vehicle_statuses s
                 WHERE s.vehicle_id = v.id AND s.is_current = 1
                 ORDER BY s.effective_at DESC) AS status_code
        FROM vehicles v
        WHERE v.vehicle_number = @plate
      `),
    pool.request()
      .input('plate', sql.NVarChar(50), vehicleNumber)
      .query<LegacyRow>(`
        SELECT TOP 1 vehicle_no, model, cce_customer, customer_name
        FROM fc_fleet_listing
        WHERE vehicle_no = @plate
      `),
  ]);

  if (canonical.status === 'rejected') {
    console.error(`[vehicle-history] canonical master lookup failed for ${vehicleNumber}:`, canonical.reason);
  }
  if (legacy.status === 'rejected') {
    console.error(`[vehicle-history] legacy listing lookup failed for ${vehicleNumber}:`, legacy.reason);
  }

  const c = canonical.status === 'fulfilled' ? canonical.value.recordset[0] : undefined;
  const l = legacy.status === 'fulfilled' ? legacy.value.recordset[0] : undefined;

  if (!c && !l) {
    return { ref: { vehicleNumber, vehicleId: null }, summary: null };
  }

  return {
    ref: { vehicleNumber, vehicleId: c?.id ?? null },
    summary: {
      vehicleNumber: c?.vehicle_number ?? l?.vehicle_no ?? vehicleNumber,
      model: c?.model ?? l?.model ?? null,
      company: c?.customer_name ?? l?.customer_name ?? null,
      cceOwner: c?.cce_owner ?? l?.cce_customer ?? null,
      status: c?.status_code ?? null,
    },
  };
}

const SUGGEST_LIMIT = 10;

/** A contains-match is a scan of both masters, so one keystroke isn't enough
 *  to trigger one. Two characters already narrows a plate hard. */
const SUGGEST_MIN_CHARS = 2;

/**
 * Typeahead over both masters. Prefix matches rank above contains-matches;
 * ties break alphabetically. Plates present in both masters appear once, with
 * whichever model the canonical master knows.
 */
export async function suggestVehicles(query: string): Promise<VehicleSuggestion[]> {
  const term = normalizePlate(query);
  if (term.length < SUGGEST_MIN_CHARS) return [];

  const pool = await getReadPool();
  const contains = `%${escapeLike(term)}%`;

  // Over-fetch per master so the merged prefix-first ranking still has ten
  // candidates after de-duplication. Settled so a typeahead still works off
  // one master when the other is unreachable.
  const [canonical, legacy] = await Promise.allSettled([
    pool.request()
      .input('contains', sql.NVarChar(60), contains)
      .query<{ vehicle_number: string; model: string | null }>(`
        SELECT TOP 20 vehicle_number, model FROM vehicles
        WHERE vehicle_number LIKE @contains ESCAPE '\\'
        ORDER BY vehicle_number
      `),
    pool.request()
      .input('contains', sql.NVarChar(60), contains)
      .query<{ vehicle_no: string; model: string | null }>(`
        SELECT TOP 20 vehicle_no, model FROM fc_fleet_listing
        WHERE vehicle_no LIKE @contains ESCAPE '\\'
        ORDER BY vehicle_no
      `),
  ]);

  if (canonical.status === 'rejected') {
    console.error('[vehicle-history] canonical master suggest failed:', canonical.reason);
  }
  if (legacy.status === 'rejected') {
    console.error('[vehicle-history] legacy listing suggest failed:', legacy.reason);
  }

  // Canonical first, so its model wins; the legacy listing only fills a plate
  // the canonical master doesn't have, or a model it left blank.
  const merged = new Map<string, VehicleSuggestion>();
  if (canonical.status === 'fulfilled') {
    for (const r of canonical.value.recordset) {
      merged.set(r.vehicle_number, { vehicleNumber: r.vehicle_number, model: r.model });
    }
  }
  if (legacy.status === 'fulfilled') {
    for (const r of legacy.value.recordset) {
      const existing = merged.get(r.vehicle_no);
      merged.set(r.vehicle_no, {
        vehicleNumber: r.vehicle_no,
        model: existing?.model ?? r.model,
      });
    }
  }

  return [...merged.values()]
    .sort((a, b) => {
      const rank = Number(!a.vehicleNumber.startsWith(term)) - Number(!b.vehicleNumber.startsWith(term));
      return rank !== 0 ? rank : a.vehicleNumber.localeCompare(b.vehicleNumber);
    })
    .slice(0, SUGGEST_LIMIT);
}
