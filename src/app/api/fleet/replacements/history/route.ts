import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool, sql } from '@/lib/db';

/**
 * Replacement History endpoint.
 *
 * Given a customer name or source vehicle number (`?q=`), returns the chain of
 * replacement vehicles ever assigned to cover each of that customer's fleet
 * vehicles, ordered chronologically. Timestamps come from fc_audit_log entries
 * on replacement_for field; currently-assigned pool rows with no audit trail
 * are included as legacy fallbacks using date_out.
 */

interface ReplacementEvent {
  poolId: string;
  poolVehicle: string | null;
  makeModel: string | null;
  poolStatus: string | null;
  reason: string | null;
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

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const url = new URL(request.url);
    const q = (url.searchParams.get('q') || '').trim();
    if (!q) {
      return NextResponse.json({ success: true, data: { chains: [], totalReplacements: 0 } });
    }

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

    const sources = sourceResult.recordset as Array<{
      vehicle_no: string;
      model: string | null;
      customer_name: string | null;
    }>;

    if (sources.length === 0) {
      return NextResponse.json({ success: true, data: { chains: [], totalReplacements: 0 } });
    }

    const sourceVehicleNos = sources.map((s) => s.vehicle_no);

    // Step 2: Collect audit-based replacement events for these source vehicles.
    const auditReq = pool.request();
    const sourceParams = sourceVehicleNos.map((v, i) => {
      const p = `v${i}`;
      auditReq.input(p, sql.NVarChar(50), v);
      return `@${p}`;
    }).join(',');

    const auditResult = await auditReq.query(`
      SELECT
        al.record_id AS pool_id,
        al.new_value AS source_vehicle,
        al.created_at AS assigned_at,
        al.user_name AS assigned_by,
        rp.vehicle AS pool_vehicle,
        rp.make_model,
        rp.status AS pool_status,
        rp.replacement_for AS pool_current_for,
        rp.replacement_reason AS reason,
        (
          SELECT TOP 1 al2.created_at
          FROM fc_audit_log al2
          WHERE al2.record_table = 'fc_replacement_pool'
            AND al2.field_name = 'replacement_for'
            AND al2.record_id = al.record_id
            AND al2.created_at > al.created_at
          ORDER BY al2.created_at ASC
        ) AS released_at
      FROM fc_audit_log al
      INNER JOIN fc_replacement_pool rp ON rp.id = al.record_id
      WHERE al.record_table = 'fc_replacement_pool'
        AND al.field_name = 'replacement_for'
        AND al.new_value IN (${sourceParams})
        AND al.new_value IS NOT NULL
        AND al.new_value <> ''
      ORDER BY al.new_value, al.created_at ASC
    `);

    // Step 3: Include currently-assigned pool rows that never had an audit row
    // (legacy data imported before audit rollout).
    const legacyReq = pool.request();
    const legacyParams = sourceVehicleNos.map((v, i) => {
      const p = `lv${i}`;
      legacyReq.input(p, sql.NVarChar(50), v);
      return `@${p}`;
    }).join(',');

    const legacyResult = await legacyReq.query(`
      SELECT
        rp.id AS pool_id,
        rp.replacement_for AS source_vehicle,
        rp.date_out AS assigned_at,
        NULL AS assigned_by,
        rp.vehicle AS pool_vehicle,
        rp.make_model,
        rp.status AS pool_status,
        rp.replacement_for AS pool_current_for,
        rp.replacement_reason AS reason,
        NULL AS released_at
      FROM fc_replacement_pool rp
      WHERE rp.replacement_for IN (${legacyParams})
        AND NOT EXISTS (
          SELECT 1 FROM fc_audit_log al
          WHERE al.record_table = 'fc_replacement_pool'
            AND al.field_name = 'replacement_for'
            AND al.record_id = rp.id
            AND al.new_value = rp.replacement_for
        )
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
      pool_id: string;
      source_vehicle: string;
      pool_vehicle: string | null;
      make_model: string | null;
      pool_status: string | null;
      pool_current_for: string | null;
      reason: string | null;
      assigned_at: Date | string | null;
      assigned_by: string | null;
      released_at: Date | string | null;
    };

    const toIso = (v: Date | string | null): string | null => {
      if (!v) return null;
      const d = v instanceof Date ? v : new Date(v);
      return isNaN(d.getTime()) ? null : d.toISOString();
    };

    for (const r of auditResult.recordset as Row[]) {
      const chain = chainMap[r.source_vehicle];
      if (!chain) continue;
      chain.replacements.push({
        poolId: r.pool_id,
        poolVehicle: r.pool_vehicle,
        makeModel: r.make_model,
        poolStatus: r.pool_status,
        reason: r.reason,
        assignedAt: toIso(r.assigned_at),
        assignedBy: r.assigned_by,
        releasedAt: toIso(r.released_at),
        isActive: r.pool_current_for === r.source_vehicle,
        isLegacy: false,
      });
    }

    for (const r of legacyResult.recordset as Row[]) {
      const chain = chainMap[r.source_vehicle];
      if (!chain) continue;
      chain.replacements.push({
        poolId: r.pool_id,
        poolVehicle: r.pool_vehicle,
        makeModel: r.make_model,
        poolStatus: r.pool_status,
        reason: r.reason,
        assignedAt: toIso(r.assigned_at),
        assignedBy: r.assigned_by,
        releasedAt: null,
        isActive: true,
        isLegacy: true,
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
