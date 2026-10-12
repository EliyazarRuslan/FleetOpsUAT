import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool } from '@/lib/db';
import { RECOVERY_IDLE_MINUTES_SQL } from '@/server/sla/recoveryIdle';
import { LIVE_SOURCE_JOB_SQL } from '@/app/(dashboard)/command-center/_lib/boardCounts';

/**
 * SLA Breach detector — v0.
 *
 * Reads current operational tables (breakdown_cases, fc_detailing_jobs)
 * directly because fc_job_events is freshly introduced and not yet
 * populated by producers. Once Phases 2/3 wire appendEvent() into the
 * mutation paths, this query should migrate to fc_job_events as the
 * primary source and the per-table queries should become fallback only.
 *
 * A breakdown case whose planner job was cancelled is not live work, so the
 * case rules (1, 3) skip it — shared rule in command-center/_lib/boardCounts.
 *
 * Rules implemented in v0:
 *   1. RECOVERY_IDLE        — breakdown reported >30min ago, no recovery
 *                             dispatched yet. Severity escalates at 60min.
 *   2. WAITLIST_AGED        — detailing job parked on WAITLIST for >7
 *                             calendar days. Severity escalates at 14d.
 *   3. BREAKDOWN_NO_REPL    — replacement was marked NEEDED and no plate /
 *                             pool cover exists yet. Undecided or NONE is
 *                             not a breach.
 *   4. RTR_AGED             — vehicle flagged Ready To Return still not
 *                             returned after >3 days. Severity escalates at 7d.
 *
 * Future rules (need event log to query cleanly):
 *   - WORKSHOP_QUOTE_AGED   — quote_pending event >24h with no approval
 *   - DETAILING_OVERDUE     — job past slot end + grace, status != COMPLETED
 *   - VOUCHER_NOT_SENT      — completed >2h, no voucher_sent event
 */

interface SlaBreach {
  id: string;
  type: 'RECOVERY_IDLE' | 'WAITLIST_AGED' | 'BREAKDOWN_NO_REPL' | 'RTR_AGED';
  severity: 'warn' | 'breach';
  vehicleNo: string | null;
  customer: string | null;
  thresholdMinutes: number;
  actualMinutes: number;
  message: string;
  href: string;
  /** Source record id: planner job id (WAITLIST_AGED, RTR_AGED) or breakdown case id. */
  caseId: string;
  /** Planner job date (yyyy-MM-dd) for the planner-job rules; null otherwise. */
  jobDate: string | null;
}

const RECOVERY_WARN_MIN = 30;
const RECOVERY_BREACH_MIN = 60;
const WAITLIST_WARN_DAYS = 7;
const WAITLIST_BREACH_DAYS = 14;
const RTR_WARN_DAYS = 3;   // pending return >3 days (badge turns red on Day 4)
const RTR_BREACH_DAYS = 7;

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const pool = await getReadPool();

    const [recoveryRes, waitlistRes, noReplRes, rtrRes] = await Promise.all([
      // Rule 1: Recovery idle — see RECOVERY_IDLE_MINUTES_SQL (Prisma UTC vs GETDATE SGT)
      pool.request().query(`
        SELECT
          bc.id,
          v.vehicle_number AS vehicle_no,
          bc.customer_name AS customer,
          idle.actual_minutes
        FROM breakdown_cases bc
        LEFT JOIN vehicles v ON v.id = bc.vehicle_id
        LEFT JOIN fc_detailing_jobs dj ON dj.id = bc.source_detailing_job_id
        CROSS APPLY (SELECT ${RECOVERY_IDLE_MINUTES_SQL} AS actual_minutes) idle
        WHERE bc.status = 'OPEN'
          AND bc.recovery_status IS NULL
          AND ${LIVE_SOURCE_JOB_SQL}
          AND idle.actual_minutes >= ${RECOVERY_WARN_MIN}
        ORDER BY bc.reported_at ASC
      `),

      // Rule 2: Waitlist aged
      pool.request().query(`
        SELECT
          dj.id,
          dj.vehicle_number AS vehicle_no,
          dj.company AS customer,
          CONVERT(VARCHAR(10), dj.job_date, 23) AS job_date,
          DATEDIFF(DAY, dj.job_date, GETDATE()) AS actual_days
        FROM fc_detailing_jobs dj
        WHERE dj.time_slot = 'WAITLIST'
          AND (dj.status IS NULL OR dj.status NOT IN ('COMPLETED', 'CANCELLED', 'READY_RETURN'))
          AND DATEDIFF(DAY, dj.job_date, GETDATE()) >= ${WAITLIST_WARN_DAYS}
        ORDER BY dj.job_date ASC
      `),

      // Rule 3: Replacement marked NEEDED, still no plate / pool cover
      pool.request().query(`
        SELECT
          bc.id,
          v.vehicle_number AS vehicle_no,
          bc.customer_name AS customer,
          idle.actual_minutes
        FROM breakdown_cases bc
        LEFT JOIN vehicles v ON v.id = bc.vehicle_id
        LEFT JOIN fc_detailing_jobs dj ON dj.id = bc.source_detailing_job_id
        CROSS APPLY (SELECT ${RECOVERY_IDLE_MINUTES_SQL} AS actual_minutes) idle
        WHERE bc.status = 'OPEN'
          AND v.vehicle_number IS NOT NULL
          AND ${LIVE_SOURCE_JOB_SQL}
          AND idle.actual_minutes >= ${RECOVERY_WARN_MIN}
          AND (
            (
              dj.id IS NOT NULL
              AND UPPER(LTRIM(RTRIM(ISNULL(dj.replacement_decision, '')))) = 'NEEDED'
              AND LTRIM(RTRIM(ISNULL(dj.replacement_vehicle, ''))) = ''
            )
            OR (
              dj.id IS NULL
              AND EXISTS (
                SELECT 1 FROM breakdown_reports br
                WHERE br.breakdown_case_id = bc.id
                  AND br.replacement_needed = 1
              )
            )
          )
          AND NOT EXISTS (
            SELECT 1 FROM fc_replacement_pool rp
            WHERE rp.replacement_for = v.vehicle_number
              AND rp.status IN ('Replacement', 'Reserved For Replacement')
          )
        ORDER BY bc.reported_at ASC
      `),

      // Rule 4: Ready To Return aged — flagged ready but not returned >3 days
      pool.request().query(`
        SELECT
          dj.id,
          dj.vehicle_number AS vehicle_no,
          dj.company AS customer,
          CONVERT(VARCHAR(10), dj.job_date, 23) AS job_date,
          DATEDIFF(DAY, dj.ready_return_at, GETDATE()) AS actual_days
        FROM fc_detailing_jobs dj
        WHERE dj.status = 'READY_RETURN'
          AND dj.ready_return_at IS NOT NULL
          AND DATEDIFF(DAY, dj.ready_return_at, GETDATE()) >= ${RTR_WARN_DAYS}
        ORDER BY dj.ready_return_at ASC
      `),
    ]);

    const breaches: SlaBreach[] = [];

    for (const r of recoveryRes.recordset as Array<{
      id: string;
      vehicle_no: string | null;
      customer: string | null;
      actual_minutes: number;
    }>) {
      const sev = r.actual_minutes >= RECOVERY_BREACH_MIN ? 'breach' : 'warn';
      breaches.push({
        id: `recovery_idle_${r.id}`,
        type: 'RECOVERY_IDLE',
        severity: sev,
        vehicleNo: r.vehicle_no,
        customer: r.customer,
        thresholdMinutes: RECOVERY_WARN_MIN,
        actualMinutes: r.actual_minutes,
        message: `Recovery idle ${r.actual_minutes} min — no dispatch yet`,
        href: `/recoveries`,
        caseId: r.id,
        jobDate: null,
      });
    }

    for (const r of waitlistRes.recordset as Array<{
      id: string;
      vehicle_no: string | null;
      customer: string | null;
      job_date: string | null;
      actual_days: number;
    }>) {
      const sev = r.actual_days >= WAITLIST_BREACH_DAYS ? 'breach' : 'warn';
      breaches.push({
        id: `waitlist_aged_${r.id}`,
        type: 'WAITLIST_AGED',
        severity: sev,
        vehicleNo: r.vehicle_no,
        customer: r.customer,
        thresholdMinutes: WAITLIST_WARN_DAYS * 1440,
        actualMinutes: r.actual_days * 1440,
        message: `Waitlist ${r.actual_days} days — needs slot or close`,
        href: r.job_date
          ? `/command-center?date=${encodeURIComponent(r.job_date)}`
          : `/command-center`,
        caseId: r.id,
        jobDate: r.job_date,
      });
    }

    for (const r of noReplRes.recordset as Array<{
      id: string;
      vehicle_no: string | null;
      customer: string | null;
      actual_minutes: number;
    }>) {
      const sev = r.actual_minutes >= RECOVERY_BREACH_MIN ? 'breach' : 'warn';
      breaches.push({
        id: `no_repl_${r.id}`,
        type: 'BREAKDOWN_NO_REPL',
        severity: sev,
        vehicleNo: r.vehicle_no,
        customer: r.customer,
        thresholdMinutes: RECOVERY_WARN_MIN,
        actualMinutes: r.actual_minutes,
        message: 'Replacement needed · none assigned',
        href: `/replacements?assign=${encodeURIComponent(r.vehicle_no ?? '')}`,
        caseId: r.id,
        jobDate: null,
      });
    }

    for (const r of rtrRes.recordset as Array<{
      id: string;
      vehicle_no: string | null;
      customer: string | null;
      job_date: string | null;
      actual_days: number;
    }>) {
      const sev = r.actual_days >= RTR_BREACH_DAYS ? 'breach' : 'warn';
      breaches.push({
        id: `rtr_aged_${r.id}`,
        type: 'RTR_AGED',
        severity: sev,
        vehicleNo: r.vehicle_no,
        customer: r.customer,
        thresholdMinutes: RTR_WARN_DAYS * 1440,
        actualMinutes: r.actual_days * 1440,
        message: `Ready to Return ${r.actual_days} days — vehicle not collected back`,
        href: `/command-center`,
        caseId: r.id,
        jobDate: r.job_date,
      });
    }

    // Sort: breach > warn, then most-aged first.
    breaches.sort((a, b) => {
      if (a.severity !== b.severity) return a.severity === 'breach' ? -1 : 1;
      return b.actualMinutes - a.actualMinutes;
    });

    const summary = {
      total: breaches.length,
      breach: breaches.filter((b) => b.severity === 'breach').length,
      warn: breaches.filter((b) => b.severity === 'warn').length,
    };

    return NextResponse.json({ success: true, data: breaches, summary });
  } catch (err) {
    console.error('[sla/breaches]', err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Failed' },
      { status: 500 },
    );
  }
}
