import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/server/db';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';

/**
 * GET /api/mobile/assignments
 *
 * Returns open BreakdownCase rows assigned to the calling mobile user.
 * Linkage: mobile user email -> web User.email -> BreakdownCase.assignedTo (User.id).
 * If no matching web user exists, returns an empty list.
 */
export async function GET(request: NextRequest) {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json(
        { success: false, error: 'Not authenticated' },
        { status: 401 },
      );
    }

    // Resolve the corresponding web user by email.
    const webUser = await db.user.findUnique({
      where: { email: mobileUser.email },
      select: { id: true },
    });

    if (!webUser) {
      return NextResponse.json({ success: true, data: [] });
    }

    const cases = await db.breakdownCase.findMany({
      where: {
        status: 'OPEN',
        assignedTo: webUser.id,
      },
      orderBy: { reportedAt: 'desc' },
      take: 100,
      include: {
        vehicle: {
          select: { vehicleNumber: true, model: true, cceOwner: true },
        },
      },
    });

    return NextResponse.json({ success: true, data: cases });
  } catch (error) {
    console.error('[mobile-assignments] Error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load assignments' },
      { status: 500 },
    );
  }
}
