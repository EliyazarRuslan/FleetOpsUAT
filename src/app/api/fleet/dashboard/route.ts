import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool } from '@/lib/db';

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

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
    ] = await Promise.all([
      // Total vehicles (from Fleet Listing — the coordinator's master list)
      pool.request().query('SELECT COUNT(*) AS total FROM fc_fleet_listing'),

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

      // Servicing alerts from vehicle_servicing
      pool.request().query(`
        SELECT
          COUNT(*) AS total,
          SUM(CASE WHEN DATEDIFF(day, GETDATE(), next_service_date) > 21 THEN 1 ELSE 0 END) AS notDue,
          SUM(CASE WHEN DATEDIFF(day, GETDATE(), next_service_date) BETWEEN 0 AND 21 THEN 1 ELSE 0 END) AS dueSoon,
          SUM(CASE WHEN DATEDIFF(day, GETDATE(), next_service_date) BETWEEN -14 AND -1 THEN 1 ELSE 0 END) AS servicingDue,
          SUM(CASE WHEN DATEDIFF(day, GETDATE(), next_service_date) < -14 THEN 1 ELSE 0 END) AS overdue
        FROM vehicle_servicing
        WHERE next_service_date IS NOT NULL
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

    const acc = accidentStats.recordset[0] || {};
    const lta = ltaStats.recordset[0] || {};
    const svc = servicingAlerts.recordset[0] || {};
    const vep = vepStats.recordset[0] || {};
    const avp = avpStats.recordset[0] || {};
    const recall = recallStats.recordset[0] || {};

    return NextResponse.json({
      success: true,
      data: {
        totalVehicles: totalVehicles.recordset[0]?.total || 0,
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
      },
    });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
