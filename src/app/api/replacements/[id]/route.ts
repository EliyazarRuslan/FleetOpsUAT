import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { db } from '@/server/db';
import { z } from 'zod';

const VALID_TRANSITIONS: Record<string, string[]> = {
  PLANNED: ['ACTIVE', 'ENDED'],
  ACTIVE: ['ENDED'],
  ENDED: [],
};

const updateSchema = z.object({
  status: z.enum(['ACTIVE', 'ENDED']),
  notes: z.string().max(1000).optional(),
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

    const existing = await db.replacementAssignment.findUnique({ where: { id } });
    if (!existing) return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });

    const allowed = VALID_TRANSITIONS[existing.status] ?? [];
    if (!allowed.includes(parsed.data.status)) {
      return NextResponse.json(
        { success: false, error: `Cannot transition from ${existing.status} to ${parsed.data.status}` },
        { status: 400 },
      );
    }

    const updates: Record<string, unknown> = { status: parsed.data.status };
    if (parsed.data.notes) updates.notes = parsed.data.notes;

    if (parsed.data.status === 'ACTIVE') {
      updates.startsAt = new Date();

      // Set replacement vehicle status to REPLACEMENT_OUT
      await db.vehicleStatus.updateMany({
        where: { vehicleId: existing.replacementVehicleId, isCurrent: true },
        data: { isCurrent: false },
      });
      await db.vehicleStatus.create({
        data: {
          vehicleId: existing.replacementVehicleId,
          code: 'REPLACEMENT_OUT',
          source: 'REPLACEMENT_ASSIGNMENT',
          isCurrent: true,
          assignmentId: id,
        },
      });
    }

    if (parsed.data.status === 'ENDED') {
      updates.endsAt = new Date();

      // Clear replacement vehicle status
      await db.vehicleStatus.updateMany({
        where: { vehicleId: existing.replacementVehicleId, isCurrent: true, code: 'REPLACEMENT_OUT' },
        data: { isCurrent: false, expiresAt: new Date() },
      });
    }

    const updated = await db.replacementAssignment.update({ where: { id }, data: updates });

    // Log event
    await db.vehicleEvent.create({
      data: {
        vehicleId: existing.replacementVehicleId,
        actorUserId: user.userId,
        eventType: parsed.data.status === 'ACTIVE' ? 'REPLACEMENT_ACTIVATED' : 'REPLACEMENT_ENDED',
        eventSummary: `Replacement ${parsed.data.status === 'ACTIVE' ? 'activated' : 'ended'} for assignment ${id}`,
      },
    });

    return NextResponse.json({ success: true, data: updated });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ success: false, error: 'Failed to update replacement' }, { status: 500 });
  }
}
