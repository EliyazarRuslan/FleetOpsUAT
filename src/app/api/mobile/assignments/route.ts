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

    const out: AssignmentCard[] = [];

    // ── 1. Breakdown cases via legacy assigned_to FK ─────────────────────
    const webUser = await db.user.findUnique({
      where: { email: mobileUser.email },
      select: { id: true },
    });

    if (webUser) {
      const cases = await db.breakdownCase.findMany({
        where: { status: 'OPEN', assignedTo: webUser.id },
        orderBy: { reportedAt: 'desc' },
        take: 100,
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
        });
      }
    }

    // ── 2. Detailing dispatches via fc_mobile_dispatches ─────────────────
    const dispatches = await db.mobileDispatch.findMany({
      where: {
        mobileUserId: mobileUser.id,
        caseType: 'DETAILING',
        status: 'DISPATCHED',
      },
      orderBy: { dispatchedAt: 'desc' },
      take: 100,
    });

    if (dispatches.length > 0) {
      const pool = await getReadPool();
      const ids = dispatches.map((d) => d.caseId);
      const req = pool.request();
      ids.forEach((id, i) => req.input(`id${i}`, sql.NVarChar(100), id));
      const placeholders = ids.map((_, i) => `@id${i}`).join(',');
      const result = await req.query(
        `SELECT * FROM fc_detailing_jobs WHERE id IN (${placeholders})`,
      );

      const jobsById = new Map<string, Record<string, unknown>>();
      for (const row of result.recordset) {
        jobsById.set(row.id, row);
      }

      for (const d of dispatches) {
        const j = jobsById.get(d.caseId);
        if (!j) continue;
        // fc_detailing_jobs uses two time-related columns:
        //   time_slot  → bucket the dispatcher picked (0930 / 1130 / 1330 / RETURNS / WAITLIST)
        //   job_timing → free-form human label (e.g. "0900hr") — falls through if time_slot blank
        // Similarly job_date and date_of_actual_detail can both hold the scheduled date.
        const jobDate = j.job_date instanceof Date
          ? j.job_date.toISOString().slice(0, 10)
          : (j.job_date as string | null) ?? null;

        out.push({
          type: 'DETAILING',
          category: 'DETAILING',
          id: d.caseId,
          dispatchId: d.id,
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
          // obu_number, fuel_type and reference are not stored on fc_detailing_jobs —
          // the driver enters them on the mobile form. Returned null so the field
          // renders empty rather than disappearing.
          obuNumber: null,
          fuelType: null,
          company: (j.company as string) ?? null,
          jobScope: (j.job_scope as string) ?? null,
          remarks: (j.remarks as string) ?? null,
          detailDate: ((j.date_of_actual_detail as string) ?? jobDate) ?? null,
          dispatchedAt: d.dispatchedAt.toISOString(),
        });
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
