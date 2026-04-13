import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { db } from '@/server/db';
import { z } from 'zod';

const overrideSchema = z.object({
  location: z.string().max(255).optional(),
  cceOwner: z.string().max(255).optional(),
  backupOwner: z.string().max(255).optional(),
  workshopPreference: z.string().max(255).optional(),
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

    const parsed = overrideSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    const override = await db.vehicleOverride.upsert({
      where: { vehicleId: id },
      create: {
        vehicleId: id,
        ...parsed.data,
        updatedByUserId: user.userId,
      },
      update: {
        ...parsed.data,
        updatedByUserId: user.userId,
      },
    });

    return NextResponse.json({ success: true, data: override });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ success: false, error: 'Override update failed' }, { status: 500 });
  }
}
