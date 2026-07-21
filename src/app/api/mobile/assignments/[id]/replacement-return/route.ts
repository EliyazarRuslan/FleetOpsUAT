import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getPool, sql } from '@/lib/db';
import { closeCustody } from '@/server/replacements/custody';

/**
 * POST /api/mobile/assignments/[id]/replacement-return
 *
 * Ends the CCR's custody leg for the replacement vehicle. Two outcomes:
 *   HQ (default)  — "Returned HQ": vehicle driven back to base
 *   DELIVERED     — "Delivered to Customer": hand-over completed, vehicle
 *                   now with the customer
 * Both close the open custody leg (in_at set); the outcome is kept in the
 * leg's notes so the card state can distinguish them. The job's
 * replacement_vehicle is the default target; an optional { vehicleNo } body
 * lets the return still work after a rejection cleared that field.
 */
const DELIVERED_NOTE = 'Delivered to customer';

const bodySchema = z.object({
  vehicleNo: z.string().trim().min(1).max(20).optional(),
  outcome: z.enum(['HQ', 'DELIVERED']).default('HQ'),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await params;

    const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: 'Invalid body' }, { status: 400 });
    }

    const pool = await getPool();
    const jobResult = await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .query<{ replacement_vehicle: string | null }>(
        `SELECT replacement_vehicle FROM fc_detailing_jobs WHERE id = @id`,
      );

    const job = jobResult.recordset[0];
    const vehicleNo =
      job?.replacement_vehicle?.trim() || parsed.data.vehicleNo?.trim() || '';
    if (!vehicleNo) {
      return NextResponse.json(
        { success: false, error: 'No replacement vehicle to return' },
        { status: 400 },
      );
    }

    const delivered = parsed.data.outcome === 'DELIVERED';
    const closed = await closeCustody(pool, {
      vehicleNo,
      jobId: id,
      notes: delivered ? DELIVERED_NOTE : 'Returned HQ',
    });

    return NextResponse.json({
      success: true,
      data: { custodyState: delivered ? 'DELIVERED' : 'RETURNED', closed },
    });
  } catch (error) {
    console.error('[mobile replacement-return] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to record return' },
      { status: 500 },
    );
  }
}
