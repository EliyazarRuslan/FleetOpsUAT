import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { getRentalEventsForVehicle } from '@/server/rentalEvents';

/**
 * GET /api/rentals/{vehicleNumber}/events
 * Movement history (CHECK_OUT / CHECK_IN) for a single vehicle, newest first,
 * with the performer's name joined from `users`.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ vehicleNumber: string }> },
) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const { vehicleNumber } = await params;
    const decoded = decodeURIComponent(vehicleNumber).trim();
    if (!decoded) {
      return NextResponse.json({ success: false, error: 'Missing vehicle number' }, { status: 400 });
    }

    const url = new URL(request.url);
    const limitRaw = parseInt(url.searchParams.get('limit') || '100', 10);
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 500) : 100;

    const events = await getRentalEventsForVehicle(decoded, limit);
    return NextResponse.json({ success: true, data: events });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[rentals events GET]', error);
    return NextResponse.json({ success: false, error: 'Failed to load rental events' }, { status: 500 });
  }
}
