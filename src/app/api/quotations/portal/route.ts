import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { getDb } from '@/server/db';
import { mintQuotationToken } from '@/server/quotationPortal';
import type { Role } from '@/types/auth';

const ALLOWED_ROLES: Role[] = ['super_admin', 'branch_manager', 'customer_service', 'cce'];

const schema = z.object({ workshopJobId: z.string().min(1).max(100) });

/**
 * POST /api/quotations/portal — staff mint a login-less quotation link for a
 * workshop to submit against a workshop job. Returns the shareable URL.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    if (!ALLOWED_ROLES.includes(user.role)) {
      return NextResponse.json({ success: false, error: 'Insufficient permissions' }, { status: 403 });
    }

    const body = await request.json().catch(() => null);
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    const db = getDb();
    const job = await db.workshopJob.findUnique({
      where: { id: parsed.data.workshopJobId },
      select: { id: true, status: true },
    });
    if (!job) return NextResponse.json({ success: false, error: 'Workshop job not found' }, { status: 404 });
    if (job.status === 'COMPLETED' || job.status === 'CANCELLED') {
      return NextResponse.json(
        { success: false, error: `Cannot request a quotation for a ${job.status.toLowerCase()} job` },
        { status: 400 },
      );
    }

    const link = await mintQuotationToken(job.id, user.userId);
    return NextResponse.json({ success: true, data: link }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[quotation portal mint]', error);
    return NextResponse.json({ success: false, error: 'Failed to create link' }, { status: 500 });
  }
}
