import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { WORKSHOP_WRITE_ROLES } from '../../access';
import { db } from '@/server/db';
import { logActionAudit } from '@/server/audit';
import { z } from 'zod';

const bodySchema = z.object({
  message: z.string().max(1000).optional(),
});

/**
 * POST /api/workshop/[id]/customer-update
 *
 * Logs a post-workshop WhatsApp/system chat update sent to the customer.
 * Stored as a VehicleEvent (eventType is a free NVarChar(50) column — see
 * REPLACEMENT_ACTIVATED / REPLACEMENT_ENDED usage in api/replacements).
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireModuleAction(request, 'workshop', 'customer-update', {
      legacyRoles: WORKSHOP_WRITE_ROLES,
    });

    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const parsed = bodySchema.safeParse(body ?? {});
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    const job = await db.workshopJob.findUnique({
      where: { id },
      select: { vehicleId: true, workshopName: true, status: true },
    });
    if (!job) return NextResponse.json({ success: false, error: 'Workshop job not found' }, { status: 404 });

    const event = await db.vehicleEvent.create({
      data: {
        vehicleId: job.vehicleId,
        actorUserId: user.userId,
        eventType: 'WORKSHOP_CUSTOMER_UPDATE',
        eventSummary: `Customer WhatsApp update sent — ${job.workshopName}: ${job.status}`.slice(0, 500),
        eventPayload: parsed.data.message ?? null,
      },
    });

    logActionAudit(user, {
      action: 'UPDATE', module: 'workshop', recordTable: 'WorkshopJob', recordId: id,
      summary: `Sent WhatsApp customer update — ${job.workshopName} (${job.status})`,
    }).catch((e) => console.error('[workshop customer-update POST] audit failed:', e));

    return NextResponse.json({ success: true, data: { id: event.id } }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ success: false, error: 'Failed to log customer update' }, { status: 500 });
  }
}
