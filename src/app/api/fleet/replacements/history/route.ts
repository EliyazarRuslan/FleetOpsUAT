import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool, sql } from '@/lib/db';

/**
 * Replacement History endpoint.
 *
 * Given a customer name or source vehicle number (`?q=`), returns the chain of
 * replacement vehicles ever assigned to cover each of that customer's fleet
 * vehicles, ordered chronologically. fc_replacement_events is the system of
 * record (one row per hop: assigned/released timestamps, actor, reason, the
 * cover each hop replaced); rows backfilled from the audit log carry no
 * reason and legacy rows no actor.
 *
 * `?match=both` also matches q against the replacement (covering) plates, so
 * a search by the replacement vehicle finds the chain it belongs to.
 */

interface ReplacementEvent {
  poolId: string;
  poolVehicle: string | null;
  makeModel: string | null;
  poolStatus: string | null;
  reason: string | null;
  /** The previous cover this hop took over from (swap), if any. */
  replacedVehicle: string | null;
  /** Breakdown case that caused this hop, when the assign came from one. */
  breakdownCaseId: string | null;
  source: string | null;
  releasedStatus: string | null;
  assignedAt: string | null;
  assignedBy: string | null;
  releasedAt: string | null;
  isActive: boolean;
  isLegacy: boolean;
}

interface ReplacementChain {
  sourceVehicle: string;
  sourceMakeModel: string | null;
  customer: string | null;
  replacements: ReplacementEvent[];
}

interface SourceRow {
  vehicle_no: string;
  model: string | null;
  customer_name: string | null;
}

/**
 * Original vehicles whose chain includes a cover (or a swapped-out cover)
 * matching q, minus those already found — with fleet details when the
 * original is in the fleet register.
 */
async function coverMatchedSources(
  pool: Awaited<ReturnType<typeof getReadPool>>,
  q: string,
  known: readonly SourceRow[],
): Promise<SourceRow[]> {
  const result = await pool.request()
    .input('q', sql.NVarChar(200), `%${q}%`)
    .query(`
      SELECT DISTINCT TOP 50 e.root_vehicle AS vehicle_no, fl.model, fl.customer_name
      FROM fc_replacement_events e
      LEFT JOIN fc_fleet_listing fl ON fl.vehicle_no = e.root_vehicle
      WHERE e.covering_vehicle LIKE @q OR e.replaced_vehicle LIKE @q
      ORDER BY e.root_vehicle
    `);
  const seen = new Set(known.map((s) => s.vehicle_no.toUpperCase()));
  return (result.recordset as SourceRow[]).filter((r) => r.vehicle_no && !seen.has(r.vehicle_no.toUpperCase()));
}

const toIso = (v: Date | string | null): string | null => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v);
  return isNaN(d.getTime()) ? null : d.toISOString();
};

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const url = new URL(request.url);
    const q = (url.searchParams.get('q') || '').trim();
    if (!q) {
      return NextResponse.json({ success: true, data: { chains: [], totalReplacements: 0 } });
    }

    // `match=both` (additive, read-only): also find chains where q matches a
    // replacement (covering) plate, not just the original vehicle / customer.
    const matchBoth = url.searchParams.get('match') === 'both';

    const pool = await getReadPool();

    // Step 1: Find source vehicles matching q — either by customer name or vehicle_no.
    const sourceReq = pool.request();
    sourceReq.input('q', sql.NVarChar(200), `%${q}%`);
    const sourceResult = await sourceReq.query(`
      SELECT DISTINCT TOP 50
        vehicle_no,
        model,
        customer_name
      FROM fc_fleet_listing
      WHERE customer_name LIKE @q OR vehicle_no LIKE @q
      ORDER BY customer_name, vehicle_no
    `);

    const sources = [...(sourceResult.recordset as SourceRow[])];
    if (matchBoth) sources.push(...await coverMatchedSources(pool, q, sources));

    if (sources.length === 0) {
      return NextResponse.json({ success: true, data: { chains: [], totalReplacements: 0 } });
    }

    const sourceVehicleNos = sources.map((s) => s.vehicle_no);

    // Step 2: Read the replacement chain from fc_replacement_events (system of
    // record — includes swap hops, reasons, actors). Pool metadata joined by
    // covering vehicle plate for model/status display.
    const evReq = pool.request();
    const evParams = sourceVehicleNos.map((v, i) => {
      const p = `v${i}`;
      evReq.input(p, sql.NVarChar(50), v);
      return `@${p}`;
    }).join(',');

    const eventsResult = await evReq.query(`
      SELECT
        e.id AS event_id,
        e.root_vehicle AS source_vehicle,
        e.covering_vehicle AS pool_vehicle,
        e.replaced_vehicle,
        e.reason,
        e.breakdown_case_id,
        e.source,
        e.assigned_at,
        e.assigned_by,
        e.released_at,
        e.released_by,
        e.released_status,
        rp.make_model,
        rp.status AS pool_status,
        rp.replacement_for AS pool_current_for
      FROM fc_replacement_events e
      LEFT JOIN fc_replacement_pool rp ON UPPER(rp.vehicle) = e.covering_vehicle
      WHERE e.root_vehicle IN (${evParams})
      ORDER BY e.root_vehicle, e.assigned_at ASC
    `);

    // Merge into chains keyed by source vehicle.
    const chainMap: Record<string, ReplacementChain> = Object.fromEntries(
      sources.map((s) => [
        s.vehicle_no,
        {
          sourceVehicle: s.vehicle_no,
          sourceMakeModel: s.model,
          customer: s.customer_name,
          replacements: [],
        },
      ]),
    );

    type Row = {
      event_id: number;
      source_vehicle: string;
      pool_vehicle: string | null;
      replaced_vehicle: string | null;
      reason: string | null;
      breakdown_case_id: string | null;
      source: string | null;
      assigned_at: Date | string | null;
      assigned_by: string | null;
      released_at: Date | string | null;
      released_status: string | null;
      make_model: string | null;
      pool_status: string | null;
      pool_current_for: string | null;
    };


    for (const r of eventsResult.recordset as Row[]) {
      // root_vehicle is stored uppercase; source list preserves fleet casing.
      const chain =
        chainMap[r.source_vehicle] ??
        Object.values(chainMap).find((c) => c.sourceVehicle.toUpperCase() === r.source_vehicle);
      if (!chain) continue;
      chain.replacements.push({
        poolId: String(r.event_id),
        poolVehicle: r.pool_vehicle,
        makeModel: r.make_model,
        poolStatus: r.pool_status,
        reason: r.reason,
        replacedVehicle: r.replaced_vehicle,
        breakdownCaseId: r.breakdown_case_id,
        source: r.source,
        releasedStatus: r.released_status,
        assignedAt: toIso(r.assigned_at),
        assignedBy: r.assigned_by,
        releasedAt: toIso(r.released_at),
        isActive: r.released_at == null,
        isLegacy: r.assigned_by == null,
      });
    }

    // Sort each chain ascending by assignedAt; null dates last. Skip empty chains.
    const chains = Object.values(chainMap).reduce<ReplacementChain[]>((acc, c) => {
      if (c.replacements.length === 0) return acc;
      acc.push({
        ...c,
        replacements: c.replacements.toSorted((a, b) => {
          if (!a.assignedAt && !b.assignedAt) return 0;
          if (!a.assignedAt) return 1;
          if (!b.assignedAt) return -1;
          return a.assignedAt.localeCompare(b.assignedAt);
        }),
      });
      return acc;
    }, []);

    const totalReplacements = chains.reduce((sum, c) => sum + c.replacements.length, 0);

    return NextResponse.json({ success: true, data: { chains, totalReplacements } });
  } catch (err) {
    console.error('[replacement-history]', err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Failed' },
      { status: 500 },
    );
  }
}
