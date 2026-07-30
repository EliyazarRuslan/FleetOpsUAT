import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { db } from '@/server/db';
import { createIncentiveForJob } from '@/server/incentives';
import { logActionAudit } from '@/server/audit';
import { z } from 'zod';

const VALID_TRANSITIONS: Record<string, string[]> = {
  PENDING: ['IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['COMPLETED', 'PENDING_QC', 'CANCELLED'],
  PENDING_QC: ['COMPLETED', 'IN_PROGRESS'],
  COMPLETED: [],
  CANCELLED: [],
};

const updateSchema = z.object({
  status: z.string().max(32).optional(),
  priority: z.enum(['NORMAL', 'HIGH', 'URGENT']).optional(),
  coordinatorName: z.string().max(255).optional(),
});

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const { id } = await params;
    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });

    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    const existing = await db.job.findUnique({ where: { id } });
    if (!existing) return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });

    // Validate status transition
    if (parsed.data.status) {
      const allowed = VALID_TRANSITIONS[existing.status] ?? [];
      if (!allowed.includes(parsed.data.status)) {
        return NextResponse.json(
          { success: false, error: `Cannot transition from ${existing.status} to ${parsed.data.status}` },
          { status: 400 },
        );
      }
    }

    const updated = await db.job.update({ where: { id }, data: parsed.data });

    if (parsed.data.status) {
      logActionAudit(user, {
        action: 'UPDATE', module: 'traffic', recordTable: 'Job', recordId: id,
        fieldName: 'status', oldValue: existing.status, newValue: parsed.data.status,
        summary: `${existing.jobType} job status ${existing.status} → ${parsed.data.status}`,
      }).catch((e) => console.error('[jobs PATCH] audit failed:', e));
    }

    // Log event if vehicle is linked
    if (parsed.data.status && existing.sourceVehicleId) {
      await db.vehicleEvent.create({
        data: {
          vehicleId: existing.sourceVehicleId,
          jobId: id,
          actorUserId: user.userId,
          eventType: 'JOB_STATUS_CHANGED',
          eventSummary: `Job ${existing.title.slice(0, 80)}: ${existing.status} → ${parsed.data.status}`,
        },
      });
    }

    // Auto-create incentive on completion. createIncentiveForJob is the compat
    // shim over accrueIncentiveForJob, so this now flows through the real
    // incentive ledger. NOTE: this passes the generic job `jobType` with no
    // explicit role (resolves against the (jobType,'ANY') rule); if these
    // jobType values don't match a seeded fc_incentive_rules row the resolved
    // rate is 0 and accrual is silently skipped — non-fatal by design.
    if (parsed.data.status === 'COMPLETED' && existing.coordinatorName) {
      await createIncentiveForJob(id, existing.coordinatorName, existing.jobType).catch(() => {});
    }

    return NextResponse.json({ success: true, data: updated });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ success: false, error: 'Failed to update job' }, { status: 500 });
  }
}
