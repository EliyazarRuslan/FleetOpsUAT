import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getReadPool } from '@/lib/db';
import { callerJobAccess } from '@/server/mobile/jobAssignment';
import { listLatestReadings } from '@/server/vehicleReadings/latest';

/**
 * GET /api/mobile/assignments/[id]/readings[?visitSeq=N]
 *
 * Latest dashboard reading per (role, checkpoint) on the job — odometer +
 * fuel/EV — for the vehicle-condition prefill. Optional `visitSeq` narrows to
 * that visit (job-level replacement checks always count). No photo URLs.
 * Only a CCR on the job may read it; anyone else gets 404.
 */
const seqSchema = z.coerce.number().int().min(1).max(1000);

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    const { id } = await params;

    const rawSeq = request.nextUrl.searchParams.get('visitSeq');
    const seq = rawSeq == null || rawSeq === '' ? null : seqSchema.safeParse(rawSeq);
    if (seq && !seq.success) return NextResponse.json({ success: false, error: 'Invalid visitSeq' }, { status: 400 });

    const pool = await getReadPool();
    const access = await callerJobAccess(pool, id, mobileUser);
    if (access !== 'OK') return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });

    const readings = await listLatestReadings(pool, id, seq ? seq.data : null);
    return NextResponse.json({ success: true, data: { readings } });
  } catch (error) {
    console.error('[mobile readings GET] failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to load readings' }, { status: 500 });
  }
}
