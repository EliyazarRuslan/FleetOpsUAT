import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { buildUtilizationReport } from '@/server/utilization';

const querySchema = z.object({
  product: z.string().trim().max(25).optional(),
});

/**
 * GET /api/utilization?product=ALL|CV|PV — live combined MX + FleetOps
 * vehicle utilization with per-vehicle adjustment/conflict drill-downs.
 */
export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, 'utilization', {
      legacyRoles: ['super_admin', 'branch_manager', 'finance'],
    });

    const parsed = querySchema.safeParse({
      product: request.nextUrl.searchParams.get('product') ?? undefined,
    });
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: 'Invalid query' }, { status: 400 });
    }

    const report = await buildUtilizationReport(parsed.data.product ?? 'ALL');
    return NextResponse.json({ success: true, data: report });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[utilization] report failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to build utilization report' }, { status: 500 });
  }
}
