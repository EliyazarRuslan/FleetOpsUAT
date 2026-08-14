import { NextResponse, type NextRequest } from 'next/server';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getReadPool } from '@/lib/db';

/**
 * GET /api/mobile/workshops
 *
 * ACTIVE GBCR workshop partners in admin-defined order — feeds the Workshop
 * dropdown on the mobile New Recovery Job form. Same rows the web Settings →
 * Workshops list manages (fc_workshops, seeded by /api/settings/workshops);
 * an environment where that table hasn't been created yet gets an empty list
 * rather than an error.
 *
 * Auth: mobile bearer JWT.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const pool = await getReadPool();
    const result = await pool.request().query(`
      IF OBJECT_ID('fc_workshops', 'U') IS NOT NULL
        SELECT label FROM fc_workshops WHERE status = 'ACTIVE' ORDER BY sort_order, label
    `);

    return NextResponse.json({
      success: true,
      data: (result.recordset ?? []).map((r: Record<string, unknown>) => String(r.label)),
    });
  } catch (error) {
    console.error('[mobile workshops] failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to load workshops' }, { status: 500 });
  }
}
