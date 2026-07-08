import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool } from '@/lib/db';
import { getMaxPool } from '@/lib/maxdb';
import { fetchGbcrFleetSummary } from '@/lib/fleet-stats';

// In-process cache (same pattern as /api/workshop/summary). This endpoint is
// polled ~every 15s; the 15 parallel aggregation queries are rebuilt at most
// once per CACHE_MS.
let cache: { payload: Record<string, unknown>; at: number } | null = null;
const CACHE_MS = 30_000;

async function loadDashboard(): Promise<Record<string, unknown>> {
  const pool = await getReadPool();

  // Run all aggregation queries in parallel
  const [
      totalVehicles,
      statusBreakdown,
      accidentStats,
      ltaStats,
      servicingAlerts,
      vepStats,
      avpStats,
      recallStats,
      replacementStats,
      topModels,
      cceWorkload,
      servicingWorklist,
      recallWorklist,
      avpWorklist,
      ltaWorklist,
    ] = await Promise.all([
      // Total + utilization — Maximo is the source of truth, using the same
      // definition as sp_CalcDailyUtilization: hired out = asset on an ACTIVE
      // pluspagreement (agreement NOT LIKE '%~%'), over eligible GBCR fleet
      // (parent NULL, gb_fixedasset set, status not PDI/SOLD/DECOMMISSIONED).
      // Falls back to the fc_fleet_listing customer-name proxy if the Maximo
      // mirror is unreachable so the dashboard never blanks out.
      (async () => {
        try {
          const maxPool = await getMaxPool();
          const s = await fetchGbcrFleetSummary(maxPool);
          return { total: s.total, assigned: s.hiredOut, idle: s.total - s.hiredOut, source: 'maximo' };
        } catch (err) {
          console.error('[fleet dashboard] Maximo utilization failed, using fc_fleet_listing proxy:', err);
          const r = await pool.request().query(`
            SELECT COUNT(*) AS total,
              SUM(CASE WHEN customer_name IS NOT NULL AND customer_name <> '' AND UPPER(customer_name) <> 'IDLE' THEN 1 ELSE 0 END) AS assigned,
              SUM(CASE WHEN customer_name IS NULL OR customer_name = '' OR UPPER(customer_name) = 'IDLE' THEN 1 ELSE 0 END) AS idle
            FROM fc_fleet_listing
          `);
          const row = r.recordset[0] ?? {};
          return { total: Number(row.total || 0), assigned: Number(row.assigned || 0), idle: Number(row.idle || 0), source: 'fleet-listing' };
        }
      })(),

      // Vehicle status breakdown (current statuses)
      pool.request().query(`
        SELECT code, COUNT(*) AS cnt
        FROM vehicle_statuses
        WHERE is_current = 1
        GROUP BY code
        ORDER BY cnt DESC
      `),

      // Accident stats
      pool.request().query(`
        SELECT
          COUNT(*) AS total,
          SUM(CASE WHEN mx_status IS NULL OR mx_status = '' THEN 1 ELSE 0 END) AS active,
          SUM(CASE WHEN claim_type = 'R' THEN 1 ELSE 0 END) AS recoverable,
          SUM(CASE WHEN claim_type LIKE '%NC%' THEN 1 ELSE 0 END) AS nonClaimable,
          AVG(CASE WHEN days_in_workshop > 0 THEN days_in_workshop END) AS avgDaysInWs,
          SUM(CASE WHEN days_in_workshop > 30 THEN 1 ELSE 0 END) AS longStay
        FROM fc_accident_cases
      `),

      // LTA inspection stats
      pool.request().query(`
        SELECT
          COUNT(*) AS total,
          SUM(CASE WHEN days_left <= 0 THEN 1 ELSE 0 END) AS overdue,
          SUM(CASE WHEN days_left > 0 AND days_left <= 14 THEN 1 ELSE 0 END) AS dueSoon,
          SUM(CASE WHEN days_left > 14 THEN 1 ELSE 0 END) AS ok
        FROM fc_lta_inspections
      `),

      // Servicing alerts from fc_fleet_listing.servicing_overdue (sheet-driven levels)
      pool.request().query(`
        SELECT
          COUNT(*) AS total,
          SUM(CASE WHEN servicing_overdue = '1.Not Due' THEN 1 ELSE 0 END) AS notDue,
          SUM(CASE WHEN servicing_overdue = '2.Due Soon' THEN 1 ELSE 0 END) AS dueSoon,
          SUM(CASE WHEN servicing_overdue = '3.Servicing Due' THEN 1 ELSE 0 END) AS servicingDue,
          SUM(CASE WHEN servicing_overdue = '4.Overdue' THEN 1 ELSE 0 END) AS overdue
        FROM fc_fleet_listing
        WHERE servicing_overdue IS NOT NULL
      `),

      // VEP stats
      pool.request().query(`
        SELECT
          COUNT(*) AS total,
          SUM(CASE WHEN need_install IS NOT NULL AND need_install != '' AND need_install != 'No' THEN 1 ELSE 0 END) AS needInstall,
          SUM(CASE WHEN status = 'Done' OR status = 'Completed' THEN 1 ELSE 0 END) AS completed
        FROM fc_vep_records
      `),

      // AVP stats
      pool.request().query(`
        SELECT
          COUNT(*) AS total,
          SUM(CASE WHEN days_to_due IS NOT NULL AND days_to_due <= 0 THEN 1 ELSE 0 END) AS overdue,
          SUM(CASE WHEN days_to_due > 0 AND days_to_due <= 21 THEN 1 ELSE 0 END) AS dueSoon
        FROM fc_avp_records
      `),

      // Recall stats
      pool.request().query(`
        SELECT
          COUNT(*) AS total,
          SUM(CASE WHEN appointment_booked IS NULL OR appointment_booked = '' THEN 1 ELSE 0 END) AS unbooked
        FROM fc_recall_campaigns
      `),

      // Replacement pool (vehicles currently out)
      pool.request().query(`
        SELECT
          code,
          COUNT(*) AS cnt,
          AVG(DATEDIFF(day, date_out, GETDATE())) AS avgDaysOut
        FROM vehicle_statuses
        WHERE is_current = 1
          AND code IN ('REPLACEMENT', 'WORKSHOP', 'SHORT_TERM', 'PENDING_CLOSE', 'PENDING_QC')
          AND date_out IS NOT NULL
        GROUP BY code
      `),

      // Top vehicle models
      pool.request().query(`
        SELECT TOP 10 model, COUNT(*) AS cnt
        FROM fc_fleet_listing
        WHERE model IS NOT NULL AND model != ''
        GROUP BY model
        ORDER BY cnt DESC
      `),

      // CCE workload distribution
      pool.request().query(`
        SELECT cce_customer AS cce, COUNT(*) AS vehicles,
          SUM(CASE WHEN servicing_overdue IN ('3.Servicing Due', '4.Overdue') THEN 1 ELSE 0 END) AS svcOverdue,
          SUM(CASE WHEN servicing_overdue = '4.Overdue' THEN 1 ELSE 0 END) AS svcCritical
        FROM fc_fleet_listing
        WHERE cce_customer IS NOT NULL AND cce_customer != ''
        GROUP BY cce_customer
        ORDER BY vehicles DESC
      `),

      // ── Action-required worklists (top offenders per category) ──
      // Servicing overdue worklist (sheet-driven 4.Overdue, most negative days first)
      pool.request().query(`
        SELECT TOP 12 vehicle_no AS vehicleNumber, model, cce_customer AS cce,
          TRY_CAST(servicing_days_to_due AS INT) AS days
        FROM fc_fleet_listing
        WHERE servicing_overdue = '4.Overdue'
        ORDER BY TRY_CAST(servicing_days_to_due AS INT) ASC
      `),

      // Recalls not yet booked
      pool.request().query(`
        SELECT TOP 12 vehicle_number AS vehicleNumber, model, cce,
          CONVERT(varchar, recall_date, 23) AS recallDate
        FROM fc_recall_campaigns
        WHERE appointment_booked IS NULL OR appointment_booked = ''
        ORDER BY recall_date ASC
      `),

      // AVP overdue
      pool.request().query(`
        SELECT TOP 12 vehicle_number AS vehicleNumber, customer, cce, days_to_due AS days
        FROM fc_avp_records
        WHERE days_to_due IS NOT NULL AND days_to_due <= 0
        ORDER BY days_to_due ASC
      `),

      // LTA overdue
      pool.request().query(`
        SELECT TOP 12 t.vehicle_number AS vehicleNumber, v.model, t.days_left AS days
        FROM fc_lta_inspections t
        LEFT JOIN fc_fleet_listing v ON v.vehicle_no = t.vehicle_number
        WHERE t.days_left IS NOT NULL AND t.days_left <= 0
        ORDER BY t.days_left ASC
      `),
    ]);

    // Build status distribution for pie chart
    const statusData = statusBreakdown.recordset.map((r: Record<string, unknown>) => ({
      name: r.code,
      value: r.cnt,
    }));

    // Build model distribution for bar chart
    const modelData = topModels.recordset.map((r: Record<string, unknown>) => ({
      name: String(r.model).length > 20 ? String(r.model).substring(0, 20) + '...' : r.model,
      count: r.cnt,
    }));

    // Build replacement pool data
    const poolData = replacementStats.recordset.map((r: Record<string, unknown>) => ({
      status: r.code,
      count: r.cnt,
      avgDaysOut: Math.round(Number(r.avgDaysOut) || 0),
    }));

    // CCE workload
    const cceData = cceWorkload.recordset.map((r: Record<string, unknown>) => ({
      cce: r.cce,
      vehicles: r.vehicles,
      svcOverdue: r.svcOverdue,
      svcCritical: r.svcCritical,
    }));

    // Action-required worklists (capped lists; totals come from kpis)
    const num = (v: unknown) => (v == null ? null : Number(v));
    const worklists = {
      servicingOverdue: servicingWorklist.recordset.map((r: Record<string, unknown>) => ({
        vehicleNumber: r.vehicleNumber, model: r.model, cce: r.cce, days: num(r.days),
      })),
      recallsUnbooked: recallWorklist.recordset.map((r: Record<string, unknown>) => ({
        vehicleNumber: r.vehicleNumber, model: r.model, cce: r.cce, recallDate: r.recallDate,
      })),
      avpOverdue: avpWorklist.recordset.map((r: Record<string, unknown>) => ({
        vehicleNumber: r.vehicleNumber, customer: r.customer, cce: r.cce, days: num(r.days),
      })),
      ltaOverdue: ltaWorklist.recordset.map((r: Record<string, unknown>) => ({
        vehicleNumber: r.vehicleNumber, model: r.model, days: num(r.days),
      })),
    };

    const acc = accidentStats.recordset[0] || {};
    const lta = ltaStats.recordset[0] || {};
    const svc = servicingAlerts.recordset[0] || {};
    const vep = vepStats.recordset[0] || {};
    const avp = avpStats.recordset[0] || {};
    const recall = recallStats.recordset[0] || {};

    return {
      totalVehicles: totalVehicles.total,
      assignedVehicles: totalVehicles.assigned,
      idleVehicles: totalVehicles.idle,
      utilizationSource: totalVehicles.source,
      kpis: {
          accidents: { total: acc.total || 0, active: acc.active || 0, recoverable: acc.recoverable || 0, nonClaimable: acc.nonClaimable || 0, avgDaysInWs: Math.round(acc.avgDaysInWs || 0), longStay: acc.longStay || 0 },
          lta: { total: lta.total || 0, overdue: lta.overdue || 0, dueSoon: lta.dueSoon || 0, ok: lta.ok || 0 },
          servicing: { total: svc.total || 0, notDue: svc.notDue || 0, dueSoon: svc.dueSoon || 0, servicingDue: svc.servicingDue || 0, overdue: svc.overdue || 0 },
          vep: { total: vep.total || 0, needInstall: vep.needInstall || 0, completed: vep.completed || 0 },
          avp: { total: avp.total || 0, overdue: avp.overdue || 0, dueSoon: avp.dueSoon || 0 },
          recalls: { total: recall.total || 0, unbooked: recall.unbooked || 0 },
        },
        charts: {
          statusDistribution: statusData,
          topModels: modelData,
          replacementPool: poolData,
          cceWorkload: cceData,
        },
      worklists,
    };
}

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    if (cache && Date.now() - cache.at < CACHE_MS) {
      return NextResponse.json({ success: true, data: cache.payload });
    }

    const payload = await loadDashboard();
    cache = { payload, at: Date.now() };

    return NextResponse.json({ success: true, data: payload });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
