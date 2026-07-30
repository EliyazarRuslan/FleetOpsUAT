import { NextRequest, NextResponse } from 'next/server';
import { AuthError, requireRole } from '@/lib/auth';
import { getReadPool } from '@/lib/db';

/**
 * GET /api/audit/modules — distinct `module` values in fc_audit_log with row
 * counts, busiest first. Drives the filter chips on the Audit Log view so the
 * chip list reflects what has actually been logged rather than a hardcoded
 * list that drifts from the access catalog.
 *
 * Labels are deliberately not returned: the client maps module → label through
 * ACCESS_MODULES, the same catalog it uses to label rows.
 */
export async function GET(request: NextRequest) {
  try {
    await requireRole(request, ['super_admin']);

    const pool = await getReadPool();
    const result = await pool.request().query(`
      SELECT module, COUNT(*) AS count
      FROM fc_audit_log
      WHERE module IS NOT NULL AND module <> ''
      GROUP BY module
      ORDER BY COUNT(*) DESC, module ASC
    `);

    return NextResponse.json({ success: true, data: result.recordset });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Failed' },
      { status: 500 },
    );
  }
}
