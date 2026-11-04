import { plainText } from '@/lib/plainText';
import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView, requireModuleCreate } from '@/server/accessControl';
import { RECOVERY_WRITE_ROLES } from './access';
import { db } from '@/server/db';
import { getReadPool, sql } from '@/lib/db';
import { changeVehicleStatus } from '@/server/mutations/vehicleStatusChange';
import { pushBreakdownNew } from '@/server/events';
import { recordGeocodedPing } from '@/server/geocode';
import { logActionAudit } from '@/server/audit';
import { z } from 'zod';

const createSchema = z.object({
  vehicleNumber: z.string().min(1).max(50),
  summary: z.string().min(1).max(500),
  severity: z.enum(['NORMAL', 'HIGH', 'CRITICAL']).default('NORMAL'),
  location: plainText(255).optional(),
  towRequired: z.boolean().default(false),
  workshopName: z.string().max(255).optional(),
  // Recovery flow fields
  incidentType: z.enum(['ACCIDENT', 'BREAKDOWN']).optional(),
  urgency: z.enum(['URGENT', 'NON_URGENT']).optional(),
  customerName: z.string().max(255).optional(),
  customerPhone: z.string().max(50).optional(),
  towVendor: z.string().max(255).optional(),
  claimType: z.enum(['OWN_DAMAGE', 'THIRD_PARTY']).optional(),
});

/** Open cases are few and all must show; this only guards a runaway table. */
const OPEN_CAP = 500;
/** Closed history (resolved + cancelled) returned with includeResolved. */
const CLOSED_CAP = 200;
/** Legacy cap for an explicit ?status= filter. */
const STATUS_CAP = 100;

function findCases(where: Record<string, unknown>, take: number) {
  return db.breakdownCase.findMany({
    where,
    orderBy: { reportedAt: 'desc' },
    take,
    include: {
      vehicle: { select: { vehicleNumber: true, model: true, cceOwner: true } },
      reportedByUser: { select: { fullName: true } },
      assignedToUser: { select: { fullName: true } },
      // Mobile-submitted breakdown/accident reports (info keyed on the device)
      // plus their evidence photos, so the recoveries card can surface them.
      // Only the latest report is shown, and only the fields the UI reads —
      // avoids over-fetching every report + all photos.
      breakdownReports: {
        orderBy: { submittedAt: 'desc' },
        take: 1,
        select: {
          callerName: true,
          callerPhone: true,
          breakdownDetails: true,
          actionTaken: true,
          remarks: true,
          workshop: true,
          towingVendor: true,
          towPhone: true,
          jobType: true,
          submittedAt: true,
          photos: { select: { id: true, url: true }, take: 20 },
        },
      },
    },
  });
}

/**
 * Cases for the Recoveries page. With includeResolved the open cases and the
 * closed history load separately — one shared `take: 100` used to let closed
 * rows crowd open cases out — and `meta.closedTotal` tells the page how many
 * closed cases exist beyond the ones returned, so nothing is capped silently.
 */
async function loadCases(status: string | null, includeResolved: boolean) {
  if (status) return { cases: await findCases({ status }, STATUS_CAP), meta: null };
  if (!includeResolved) return { cases: await findCases({ status: 'OPEN' }, OPEN_CAP), meta: null };
  const closedWhere = { status: { not: 'OPEN' } };
  const [open, closed, closedTotal] = await Promise.all([
    findCases({ status: 'OPEN' }, OPEN_CAP),
    findCases(closedWhere, CLOSED_CAP),
    db.breakdownCase.count({ where: closedWhere }),
  ]);
  return { cases: [...open, ...closed], meta: { closedTotal, closedReturned: closed.length } };
}

export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, 'recoveries', { legacyRoles: RECOVERY_WRITE_ROLES });

    const url = new URL(request.url);
    const status = url.searchParams.get('status');
    const includeResolved = url.searchParams.get('includeResolved') === 'true';

    const { cases, meta } = await loadCases(status, includeResolved);

    // Source detailing jobs for accident cases replicated from a FAILED
    // workshop visit — Recoveries renders them read-only with an editable
    // Workshop & Job Scope.
    const sourceIds = [...new Set(cases.flatMap((c) => (c.sourceDetailingJobId ? [c.sourceDetailingJobId] : [])))];
    const sourceJobs = new Map<string, Record<string, unknown>>();
    if (sourceIds.length > 0) {
      const pool = await getReadPool();
      const req = pool.request();
      const params = sourceIds.map((id, i) => {
        req.input(`sj${i}`, sql.NVarChar(100), id);
        return `@sj${i}`;
      });
      const result = await req.query(`
        SELECT id, detail_id, job_type, vehicle_number, vehicle_model, address,
               username, contact_number, company, job_pic, job_time,
               replacement_decision, replacement_vehicle, replacement_vehicle_model, remarks,
               workshop_scopes, status
        FROM fc_detailing_jobs WHERE id IN (${params.join(', ')})
      `);
      for (const r of result.recordset as Record<string, unknown>[]) {
        sourceJobs.set(r.id as string, {
          id: r.id,
          detailId: r.detail_id,
          jobType: r.job_type,
          vehicleNumber: r.vehicle_number,
          vehicleModel: r.vehicle_model,
          address: r.address,
          customerName: r.username,
          contactNumber: r.contact_number,
          company: r.company,
          jobPic: r.job_pic,
          jobTime: r.job_time,
          replacementDecision: r.replacement_decision,
          replacementVehicle: r.replacement_vehicle,
          replacementVehicleModel: r.replacement_vehicle_model,
          remarks: r.remarks,
          workshopScopes: typeof r.workshop_scopes === 'string' ? r.workshop_scopes : null,
          status: r.status,
        });
      }
    }

    // Pool holder: latest active mobile dispatch per case — the SRT who
    // accepted/was sent the job. Falls back to assignedToUser for legacy rows.
    const holderByCase = new Map<string, string>();
    if (cases.length > 0) {
      const dispatches = await db.mobileDispatch.findMany({
        where: {
          caseType: 'BREAKDOWN',
          caseId: { in: cases.map((c) => c.id) },
          status: { notIn: ['CANCELLED', 'COMPLETED'] },
        },
        orderBy: { dispatchedAt: 'desc' },
        select: { caseId: true, mobileUserId: true },
      });
      const mobileIds = [...new Set(dispatches.map((d) => d.mobileUserId))];
      const mobileUsers = mobileIds.length
        ? await db.mobileUser.findMany({
            where: { id: { in: mobileIds } },
            select: { id: true, fullName: true, email: true },
          })
        : [];
      const nameById = new Map(mobileUsers.map((m) => [m.id, m.fullName?.trim() || m.email]));
      for (const d of dispatches) {
        if (!holderByCase.has(d.caseId)) {
          const name = nameById.get(d.mobileUserId);
          if (name) holderByCase.set(d.caseId, name);
        }
      }
    }

    // Compute time since reported + flatten mobile photos / latest mobile report.
    const now = Date.now();
    const data = cases.map((c) => {
      const { breakdownReports, ...rest } = c;
      const mobilePhotos = breakdownReports.flatMap((r) =>
        r.photos.map((p) => ({ id: p.id, url: p.url })),
      );
      const latest = breakdownReports[0];
      return {
        ...rest,
        sourceJob: c.sourceDetailingJobId
          ? sourceJobs.get(c.sourceDetailingJobId) ?? null
          : null,
        minutesSinceReport: Math.floor((now - c.reportedAt.getTime()) / 60_000),
        holderName: holderByCase.get(c.id) ?? c.assignedToUser?.fullName ?? null,
        mobilePhotos,
        mobileReport: latest
          ? {
              callerName: latest.callerName,
              callerPhone: latest.callerPhone,
              breakdownDetails: latest.breakdownDetails,
              actionTaken: latest.actionTaken ?? null,
              remarks: latest.remarks,
              workshop: latest.workshop,
              towingVendor: latest.towingVendor,
              towPhone: latest.towPhone,
              jobType: latest.jobType,
              submittedAt: latest.submittedAt,
            }
          : null,
      };
    });

    return NextResponse.json({ success: true, data, ...(meta ? { meta } : {}) });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[breakdowns GET]', error);
    return NextResponse.json({ success: false, error: 'Failed to load breakdowns' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireModuleCreate(request, 'recoveries', { legacyRoles: RECOVERY_WRITE_ROLES });

    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });

    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    const {
      vehicleNumber, summary, severity, location, towRequired, workshopName,
      incidentType, urgency, customerName, customerPhone, towVendor, claimType,
    } = parsed.data;

    const vehicle = await db.vehicle.findUnique({ where: { vehicleNumber } });
    if (!vehicle) {
      return NextResponse.json({ success: false, error: `Vehicle ${vehicleNumber} not found` }, { status: 404 });
    }

    // Auto-determine urgency if not set
    const resolvedUrgency = urgency ?? (severity === 'CRITICAL' || towRequired ? 'URGENT' : 'NON_URGENT');

    // Auto-populate CCE from fleet listing
    let assignedCce: string | null = null;
    try {
      const pool = await getReadPool();
      const cceResult = await pool.request()
        .input('vn', vehicleNumber)
        .query('SELECT cce_customer FROM fc_fleet_listing WHERE vehicle_no = @vn');
      assignedCce = cceResult.recordset[0]?.cce_customer || null;
    } catch { /* fleet listing may not have this vehicle */ }

    const [breakdown] = await Promise.all([
      db.breakdownCase.create({
        data: {
          vehicleId: vehicle.id,
          reportedByUserId: user.userId,
          status: 'OPEN',
          severity,
          summary,
          location,
          towRequired,
          workshopName,
          incidentType: incidentType ?? 'BREAKDOWN',
          urgency: resolvedUrgency,
          recoveryStatus: resolvedUrgency === 'URGENT' ? 'DISPATCHED' : null,
          customerName,
          customerPhone,
          towVendor,
          claimType,
          assignedTo: null,
          assignedCce,
        },
      }),
      // Set vehicle status to BREAKDOWN
      changeVehicleStatus({
        vehicleId: vehicle.id,
        newCode: 'BREAKDOWN',
        source: 'BREAKDOWN_CASE',
        actorUserId: user.userId,
        notes: `${resolvedUrgency === 'URGENT' ? 'URGENT' : ''} Breakdown: ${summary}`,
      }).catch(() => {}),
      // Log event
      db.vehicleEvent.create({
        data: {
          vehicleId: vehicle.id,
          actorUserId: user.userId,
          eventType: resolvedUrgency === 'URGENT' ? 'RECOVERY_DISPATCHED' : 'BREAKDOWN_REPORTED',
          eventSummary: `${resolvedUrgency === 'URGENT' ? 'URGENT recovery dispatched' : 'Breakdown reported'}: ${summary}`,
          eventPayload: JSON.stringify({ severity, towRequired, location, urgency: resolvedUrgency, towVendor }),
        },
      }),
    ]);

    // Auto-geocode the keyed-in breakdown location into fc_location_pings (fire-and-forget).
    if (location) void recordGeocodedPing({ text: location, vehicle: vehicleNumber, jobId: breakdown.id }).catch(() => {});

    // Fan out a mobile push to the assignee (non-blocking, silent on failure).
    if (user?.userId) {
      try {
        const { sendPushToUser } = await import('@/server/fcm');
        await sendPushToUser(user.userId, {
          title: `${resolvedUrgency ?? 'Breakdown'}: ${vehicleNumber}`,
          body: summary,
          data: {
            type: 'breakdown.assigned',
            breakdownCaseId: breakdown.id,
            urgency: String(resolvedUrgency ?? ''),
          },
        });
      } catch (err) {
        console.warn('FCM push failed:', err);
      }
    }

    // Push real-time event
    pushBreakdownNew({ id: breakdown.id, vehicleNumber, severity, urgency: resolvedUrgency });

    logActionAudit(user, {
      action: 'CREATE', module: 'recoveries', recordTable: 'BreakdownCase', recordId: breakdown.id,
      summary: `Reported ${resolvedUrgency === 'URGENT' ? 'URGENT ' : ''}breakdown for ${vehicleNumber}: ${summary}`,
    }).catch((e) => console.error('[breakdowns POST] audit failed:', e));

    return NextResponse.json({ success: true, data: breakdown }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ success: false, error: 'Failed to report breakdown' }, { status: 500 });
  }
}
