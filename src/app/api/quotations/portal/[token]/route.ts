import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/server/db';
import { verifyQuotationToken } from '@/server/quotationPortal';

/**
 * GET /api/quotations/portal/[token] — public (no login). Verify the token and
 * return the workshop-job context so the portal can show what's being quoted.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await params;
    const verified = await verifyQuotationToken(token);
    if (!verified) {
      return NextResponse.json({ success: false, error: 'This quotation link is invalid or has expired.' }, { status: 404 });
    }

    const db = getDb();
    const job = await db.workshopJob.findUnique({
      where: { id: verified.workshopJobId },
      select: {
        id: true,
        workshopName: true,
        workOrderNumber: true,
        status: true,
        vehicle: { select: { vehicleNumber: true, model: true, customerName: true } },
      },
    });
    if (!job) {
      return NextResponse.json({ success: false, error: 'Workshop job no longer exists.' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      data: {
        workshopName: job.workshopName ?? null,
        woNum: job.workOrderNumber ?? null,
        vehicleNumber: job.vehicle?.vehicleNumber ?? null,
        vehicleModel: job.vehicle?.model ?? null,
        customerName: job.vehicle?.customerName ?? null,
        closed: job.status === 'COMPLETED' || job.status === 'CANCELLED',
      },
    });
  } catch (error) {
    console.error('[quotation portal context]', error);
    return NextResponse.json({ success: false, error: 'Failed to load' }, { status: 500 });
  }
}
