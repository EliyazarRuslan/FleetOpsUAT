import { NextRequest, NextResponse } from 'next/server';
import { getReadPool } from '@/lib/db';
import { hasSameTripColumn } from '@/server/sameTrip/schema';
import { offerableCandidates } from '@/server/sameTrip/office';
import { errorResponse, requireSameTripEdit, unavailable } from '@/server/sameTrip/http';

const MAX_Q = 50;

/** Jobs the office can link to this one (same company, +-7 days, room in the trip). */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  try {
    await requireSameTripEdit(request);
    const { id } = await params;
    const q = (request.nextUrl.searchParams.get('q') ?? '').trim().slice(0, MAX_Q);
    const pool = await getReadPool();
    if (!(await hasSameTripColumn(pool))) return unavailable();
    const data = await offerableCandidates(pool, id, q || undefined);
    return NextResponse.json({ success: true, data });
  } catch (err) {
    const handled = errorResponse(err);
    if (handled) return handled;
    console.error('[same trip] candidates failed:', err);
    return NextResponse.json({ success: false, error: 'Failed to load candidates' }, { status: 500 });
  }
}
