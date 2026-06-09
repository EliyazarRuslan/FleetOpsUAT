import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/server/db';
import { getReadPool, sql } from '@/lib/db';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';

/**
 * GET /api/mobile/assignments
 *
 * Returns the driver's open queue. Combines two sources:
 *
 *   1. BreakdownCase rows where assigned_to → web User matching this mobile
 *      user's email. Legacy linkage retained for breakdowns already routed
 *      via Recoveries → Dispatch.
 *
 *   2. fc_mobile_dispatches rows where mobile_user_id = caller. Generic
 *      polymorphic link supporting DETAILING / ACCIDENT / future case types
 *      that don't have a typed FK on the source table.
 *
 * Output shape is a tagged-union DTO consumed by the Android app's
 * AssignmentDto. The `type` field selects which form the app opens on tap.
 */

interface BreakdownCard {
  type: 'BREAKDOWN';
  // Mobile-side dispatch bucket. Maps incidentType → ACCIDENT / BREAKDOWN so
  // the Android app can pick the right form variant without re-checking
  // incidentType. DETAILING cards always carry category='DETAILING'.
  category: 'BREAKDOWN' | 'ACCIDENT';
  id: string;
  vehicleNumber: string;
  vehicleModel: string;
  status: string;
  severity: string | null;
  urgency: string | null;
  summary: string;
  location: string | null;
  customerName: string | null;
  customerPhone: string | null;
  incidentType: string | null;
  towRequired: boolean;
  reportedAt: string;
  appointmentAt: string | null;
  jobRef: string | null;
}

interface DetailingCard {
  type: 'DETAILING';
  category: 'DETAILING';
  id: string;
  dispatchId: string;
  detailNo: string | null;
  vehicleNumber: string | null;
  vehicleModel: string | null;
  addressOfDetail: string | null;
  purposeOfDetail: string | null;
  jobPic: string | null;
  replacementVehicle: string | null;
  replacementVehicleModel: string | null;
  startTime: string | null;
  timeSlot: string | null;
  userName: string | null;
  contactNumber: string | null;
  obuNumber: string | null;
  fuelType: string | null;
  company: string | null;
  jobScope: string | null;
  remarks: string | null;
  detailDate: string | null;
  dispatchedAt: string;
  jobRef: string | null;
}

type AssignmentCard = BreakdownCard | DetailingCard;

export async function GET(request: NextRequest) {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json(
        { success: false, error: 'Not authenticated' },
        { status: 401 },
      );
    }

    // Mobile runners (CCR/SRT) see the FULL open queue, not a per-user slice.
    // Any authenticated mobile session may view + action every open job.
    void mobileUser;
    const out: AssignmentCard[] = [];

    // ── 1. All OPEN breakdown / accident cases ───────────────────────────
    const cases = await db.breakdownCase.findMany({
      where: { status: 'OPEN' },
      orderBy: { reportedAt: 'desc' },
      take: 200,
      include: {
        vehicle: { select: { vehicleNumber: true, model: true, cceOwner: true } },
      },
    });
    for (const c of cases) {
      // category: ACCIDENT if incident_type is ACCIDENT, otherwise BREAKDOWN
      // (covers BREAKDOWN explicit + legacy NULL incidentType rows).
      const category: 'ACCIDENT' | 'BREAKDOWN' =
        c.incidentType === 'ACCIDENT' ? 'ACCIDENT' : 'BREAKDOWN';
      out.push({
        type: 'BREAKDOWN',
        category,
        id: c.id,
        vehicleNumber: c.vehicle?.vehicleNumber ?? '—',
        vehicleModel: c.vehicle?.model ?? '',
        status: c.status,
        severity: c.severity,
        urgency: c.urgency,
        summary: c.summary,
        location: c.location ?? c.vehicle?.cceOwner ?? '',
        customerName: c.customerName,
        customerPhone: c.customerPhone,
        incidentType: c.incidentType,
        towRequired: c.towRequired,
        reportedAt: c.reportedAt.toISOString(),
        appointmentAt: c.appointmentAt ? c.appointmentAt.toISOString() : null,
        jobRef: null,
      });
    }

    // ── 2. All OPEN detailing jobs (anything not COMPLETED) ──────────────
    // Read fc_detailing_jobs directly — the dispatch link is irrelevant now
    // that runners share one queue. Both detailingJobId and dispatchId are
    // optional on the report endpoint, so dispatchId can be left blank.
    const pool = await getReadPool();
    const result = await pool.request().query(
      `SELECT TOP 200 * FROM fc_detailing_jobs
       WHERE (status IS NULL OR status <> 'COMPLETED')
       ORDER BY job_date DESC`,
    );

    for (const j of result.recordset as Record<string, unknown>[]) {
      const jobDate = j.job_date instanceof Date
        ? j.job_date.toISOString().slice(0, 10)
        : (j.job_date as string | null) ?? null;
      const detailDate = ((j.date_of_actual_detail as string) ?? jobDate) ?? null;

      out.push({
        type: 'DETAILING',
        category: 'DETAILING',
        id: j.id as string,
        // No dispatch row in the shared-queue model — reuse the job id so the
        // form has a stable handle; the report endpoint treats it as optional.
        dispatchId: j.id as string,
        detailNo: (j.detail_id as string) ?? null,
        vehicleNumber: (j.vehicle_number as string) ?? null,
        vehicleModel: (j.vehicle_model as string) ?? null,
        addressOfDetail: (j.address as string) ?? null,
        purposeOfDetail: (j.job_type as string) ?? null,
        jobPic: (j.job_pic as string) ?? null,
        replacementVehicle: (j.replacement_vehicle as string) ?? null,
        replacementVehicleModel: (j.replacement_vehicle_model as string) ?? null,
        startTime: (j.job_time as string) ?? null,
        timeSlot: ((j.time_slot as string) ?? (j.job_timing as string)) ?? null,
        userName: (j.username as string) ?? null,
        contactNumber: (j.contact_number as string) ?? null,
        obuNumber: null,
        fuelType: null,
        company: (j.company as string) ?? null,
        jobScope: (j.job_scope as string) ?? null,
        remarks: (j.remarks as string) ?? null,
        detailDate,
        dispatchedAt: detailDate ?? jobDate ?? '',
        jobRef: null,
      });
    }

    // ── 3. Enrich each card with its job ref from fc_runner_tokens ─────────
    if (out.length > 0) {
      const jobIds = out.map((c) => c.id);
      const tokenReq = pool.request();
      const inParams = jobIds.map((id, i) => {
        tokenReq.input(`id${i}`, sql.NVarChar(100), id);
        return `@id${i}`;
      });
      const tokenResult = await tokenReq.query<{ job_id: string; job_ref: string }>(
        `SELECT job_id, MAX(job_ref) AS job_ref
         FROM fc_runner_tokens
         WHERE job_id IN (${inParams.join(',')})
         GROUP BY job_id`,
      );
      const refMap = new Map<string, string>(
        tokenResult.recordset.map((r) => [r.job_id, r.job_ref]),
      );
      for (const card of out) {
        card.jobRef = refMap.get(card.id) ?? null;
      }
    }

    return NextResponse.json({ success: true, data: out });
  } catch (error) {
    console.error('[mobile-assignments] Error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load assignments' },
      { status: 500 },
    );
  }
}
