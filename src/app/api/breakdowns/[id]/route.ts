import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView, requireModuleAction } from '@/server/accessControl';
import { RECOVERY_WRITE_ROLES } from '../access';
import { db } from '@/server/db';
import { changeVehicleStatus } from '@/server/mutations/vehicleStatusChange';
import { accrueIncentiveForJob } from '@/server/incentives';
import { logRowDiffAudit } from '@/server/audit';
import { findActiveWorkshopJob } from '@/server/workshop/findActiveWorkshopJob';
import { z } from 'zod';

const updateSchema = z.object({
  status: z.enum(['OPEN', 'RESOLVED']).optional(),
  severity: z.enum(['NORMAL', 'HIGH', 'CRITICAL']).optional(),
  workshopName: z.string().max(255).optional(),
  towRequired: z.boolean().optional(),
  // Recovery flow
  recoveryTeam: z.string().max(255).optional(),
  towVendor: z.string().max(255).optional(),
  onsiteVendor: z.string().max(255).optional(),
  recoveryStatus: z.enum(['DISPATCHED', 'ONSITE', 'RECOVERED', 'CANCELLED']).optional(),
  appointmentAt: z.iso.datetime().optional(),
  claimType: z.enum(['OWN_DAMAGE', 'THIRD_PARTY']).optional(),
  sendToWorkshop: z.boolean().optional(),
  // PIC assignment
  assignedTo: z.number().int().optional(),
  assignedCce: z.string().max(100).optional(),
  // Close-case reason (Resolve case dialog). breakdown_cases has no notes
  // column, so it is kept on the audit entry, the resolve vehicle event and
  // the vehicle status history row — never on the case itself.
  reason: z.string().trim().max(500).optional(),
});

const RECOVERY_TRANSITIONS: Record<string, string[]> = {
  DISPATCHED: ['ONSITE', 'CANCELLED'],
  ONSITE: ['RECOVERED', 'CANCELLED'],
  RECOVERED: [],
  CANCELLED: [],
};

const BD_AUDIT_FIELDS: Record<string, string> = {
  status: 'Status', severity: 'Severity', workshopName: 'Workshop', towRequired: 'Tow Required',
  recoveryTeam: 'Recovery Team', towVendor: 'Tow Vendor', onsiteVendor: 'Onsite Vendor',
  recoveryStatus: 'Recovery Status', appointmentAt: 'Appointment', claimType: 'Claim Type',
  assignedTo: 'Assigned To', assignedCce: 'Assigned CCE',
};

/** Attach the breakdown's job link to an already-active workshop job, without stealing an existing link. */
async function linkExistingWorkshopJob(
  activeJob: { id: string; jobId: string | null },
  jobId: string | null,
): Promise<unknown> {
  if (activeJob.jobId || !jobId) return null;
  return db.workshopJob.update({ where: { id: activeJob.id }, data: { jobId } });
}

type UpdateInput = z.infer<typeof updateSchema>;
type ExistingCase = NonNullable<Awaited<ReturnType<typeof db.breakdownCase.findUnique>>>;
type Actor = Awaited<ReturnType<typeof requireModuleView>>;

interface Resolution {
  id: string;
  user: Actor;
  existing: ExistingCase;
  data: UpdateInput;
  /** Close-case reason from the Resolve case dialog; null when none given. */
  reason: string | null;
}

const reasonPayload = (reason: string | null) => (reason ? JSON.stringify({ reason }) : undefined);

/** Resolved into a workshop: WORKSHOP status, one active workshop job, event. */
async function resolveToWorkshop({ id, user, existing, reason }: Resolution, wsName: string): Promise<void> {
  // One active workshop job per vehicle: reuse it rather than opening a
  // second row on /workshop. Only claim its job link when it has none.
  const activeJob = await findActiveWorkshopJob(existing.vehicleId);

  await Promise.all([
    changeVehicleStatus({
      vehicleId: existing.vehicleId,
      newCode: 'WORKSHOP',
      source: 'BREAKDOWN_CASE',
      actorUserId: user.userId,
      workshopName: wsName,
      notes: `Post-breakdown: sent to ${wsName}${reason ? ` — ${reason}` : ''}`,
    }).catch((e) => console.error('[breakdowns PATCH] workshop status change failed:', e)),
    activeJob
      ? linkExistingWorkshopJob(activeJob, existing.jobId)
      // Create workshop job so it appears on Workshop page
      : db.workshopJob.create({
        data: {
          vehicleId: existing.vehicleId,
          jobId: existing.jobId,
          workshopName: wsName,
          repairType: 'ACCIDENT_REPAIR',
          status: 'CHECK_IN',
          notes: `From breakdown #${id}: ${existing.summary}`,
          createdByUserId: user.userId,
        },
      }),
    db.vehicleEvent.create({
      data: {
        vehicleId: existing.vehicleId,
        actorUserId: user.userId,
        eventType: 'BREAKDOWN_TO_WORKSHOP',
        eventSummary: activeJob
          ? `Breakdown resolved → linked to existing workshop job ${activeJob.id} at ${activeJob.workshopName}`
          : `Breakdown resolved → workshop job created at ${wsName}`,
        eventPayload: reasonPayload(reason),
      },
    }),
  ]);
}

/** Resolved without workshop — back to AVAILABLE via the canonical mutation.
 *  The old bare updateMany cleared BREAKDOWN without a new current row,
 *  leaving the vehicle with NO current status. */
async function resolveToAvailable({ id, user, existing, reason }: Resolution): Promise<void> {
  await changeVehicleStatus({
    vehicleId: existing.vehicleId,
    newCode: 'AVAILABLE',
    source: 'BREAKDOWN',
    actorUserId: user.userId,
    breakdownCaseId: id,
    ...(reason ? { notes: `Case closed: ${reason}` } : {}),
  });

  await db.vehicleEvent.create({
    data: {
      vehicleId: existing.vehicleId,
      actorUserId: user.userId,
      eventType: 'BREAKDOWN_RESOLVED',
      eventSummary: `Breakdown resolved for case ${id}${reason ? ` — ${reason}` : ''}`,
      eventPayload: reasonPayload(reason),
    },
  });
}

/** Close Case side effects: vehicle status (workshop or available) and the
 *  best-effort recovery incentive. */
async function applyResolution(r: Resolution): Promise<void> {
  const wsName = r.data.workshopName || r.existing.workshopName;
  if (r.data.sendToWorkshop && wsName) await resolveToWorkshop(r, String(wsName));
  else await resolveToAvailable(r);

  // Credits the named recovery team (incoming override or the value already
  // on the case). Skips when no team is recorded — nobody to credit. Accrual
  // is non-critical and must never break the resolution.
  const recoveryCompleter = r.data.recoveryTeam ?? r.existing.recoveryTeam;
  if (!recoveryCompleter) return;
  await accrueIncentiveForJob({
    jobType: 'RECOVERY',
    jobId: r.id,
    completerName: recoveryCompleter,
    role: 'recovery_team',
    sourceRef: r.id,
  }).catch((e) => console.error('[breakdowns PATCH] incentive accrual failed:', e));
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireModuleView(request, 'recoveries', { legacyRoles: RECOVERY_WRITE_ROLES });

    const { id } = await params;
    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });

    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    // Resolving the case is the Close Case action (clears vehicle status,
    // may open a workshop job, accrues the recovery incentive).
    if (parsed.data.status === 'RESOLVED') {
      await requireModuleAction(request, 'recoveries', 'close-case', { legacyRoles: RECOVERY_WRITE_ROLES });
    }

    const existing = await db.breakdownCase.findUnique({ where: { id } });
    if (!existing) return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });

    // Validate recovery status transition
    if (parsed.data.recoveryStatus && existing.recoveryStatus) {
      const allowed = RECOVERY_TRANSITIONS[existing.recoveryStatus] ?? [];
      if (!allowed.includes(parsed.data.recoveryStatus)) {
        return NextResponse.json(
          { success: false, error: `Cannot transition recovery from ${existing.recoveryStatus} to ${parsed.data.recoveryStatus}` },
          { status: 400 },
        );
      }
    }

    const updates: Record<string, unknown> = {};
    if (parsed.data.status) updates.status = parsed.data.status;
    if (parsed.data.severity) updates.severity = parsed.data.severity;
    if (parsed.data.workshopName) updates.workshopName = parsed.data.workshopName;
    if (parsed.data.towRequired !== undefined) updates.towRequired = parsed.data.towRequired;
    if (parsed.data.recoveryTeam) updates.recoveryTeam = parsed.data.recoveryTeam;
    if (parsed.data.towVendor) updates.towVendor = parsed.data.towVendor;
    if (parsed.data.onsiteVendor) updates.onsiteVendor = parsed.data.onsiteVendor;
    if (parsed.data.recoveryStatus) updates.recoveryStatus = parsed.data.recoveryStatus;
    if (parsed.data.appointmentAt) updates.appointmentAt = new Date(parsed.data.appointmentAt);
    if (parsed.data.claimType) updates.claimType = parsed.data.claimType;
    if (parsed.data.assignedTo !== undefined) updates.assignedTo = parsed.data.assignedTo;
    if (parsed.data.assignedCce !== undefined) updates.assignedCce = parsed.data.assignedCce;

    if (parsed.data.status === 'RESOLVED') {
      updates.resolvedAt = new Date();
    }

    const updated = await db.breakdownCase.update({ where: { id }, data: updates });

    const reason = parsed.data.status === 'RESOLVED' ? parsed.data.reason || null : null;
    logRowDiffAudit(user, 'recoveries', 'BreakdownCase', id, parsed.data, existing, BD_AUDIT_FIELDS, reason ? `Closed case: ${reason}` : undefined)
      .catch((e) => console.error('[breakdowns PATCH] audit failed:', e));

    // Event logging per action type
    if (parsed.data.status === 'RESOLVED') {
      await applyResolution({ id, user, existing, data: parsed.data, reason });
    }

    if (parsed.data.recoveryStatus) {
      await db.vehicleEvent.create({
        data: {
          vehicleId: existing.vehicleId,
          actorUserId: user.userId,
          eventType: `RECOVERY_${parsed.data.recoveryStatus}`,
          eventSummary: `Recovery ${parsed.data.recoveryStatus.toLowerCase()}: ${existing.summary}`,
          eventPayload: JSON.stringify({
            recoveryTeam: parsed.data.recoveryTeam ?? existing.recoveryTeam,
            towVendor: parsed.data.towVendor ?? existing.towVendor,
          }),
        },
      });
    }

    if (parsed.data.severity && parsed.data.severity !== existing.severity) {
      await db.vehicleEvent.create({
        data: {
          vehicleId: existing.vehicleId,
          actorUserId: user.userId,
          eventType: 'BREAKDOWN_ESCALATED',
          eventSummary: `Severity changed: ${existing.severity} → ${parsed.data.severity}`,
        },
      });
    }

    return NextResponse.json({ success: true, data: updated });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ success: false, error: 'Failed to update breakdown' }, { status: 500 });
  }
}
