import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { changeVehicleStatus } from '@/server/mutations/vehicleStatusChange';
import { VEHICLE_STATUS_CODES } from '@/server/status/transitions';
import { z } from 'zod';

const statusSchema = z.object({
  code: z.enum(VEHICLE_STATUS_CODES),
  dateOut: z.string().datetime().nullable().optional(),
  dateReadyToReturn: z.string().datetime().nullable().optional(),
  workshopName: z.string().max(255).nullable().optional(),
  replacementForVehicleId: z.string().max(100).nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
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

    const parsed = statusSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    const { code, dateOut, dateReadyToReturn, workshopName, replacementForVehicleId, notes } = parsed.data;

    const result = await changeVehicleStatus({
      vehicleId: id,
      newCode: code,
      actorUserId: user.userId,
      dateOut: dateOut ? new Date(dateOut) : undefined,
      dateReadyToReturn: dateReadyToReturn ? new Date(dateReadyToReturn) : undefined,
      workshopName,
      replacementForVehicleId,
      notes,
    });

    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    if (error instanceof Error && error.message.startsWith('Invalid transition')) {
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }
    return NextResponse.json({ success: false, error: 'Status change failed' }, { status: 500 });
  }
}
