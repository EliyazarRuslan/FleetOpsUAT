import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { getPool, sql } from '@/lib/db';
import type { Role } from '@/types/auth';

const SELF_COLLECT_ROLES: Role[] = [
  'cce',
  'customer_service',
  'super_admin',
  'branch_manager',
];

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireModuleAction(request, 'self-collect', 'picked', { legacyRoles: SELF_COLLECT_ROLES });
    const { id } = await params;

    const pool = await getPool();
    const existing = await pool.request()
      .input('id', sql.NVarChar(100), id)
      .query(`
        SELECT status, is_self_collect, self_collect_ready_at
        FROM jobs WHERE id = @id
      `);

    if (existing.recordset.length === 0) {
      return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
    }
    const row = existing.recordset[0];
    if (!row.is_self_collect || row.self_collect_ready_at == null) {
      return NextResponse.json(
        { success: false, error: 'Job not in self-collect ready state' },
        { status: 400 },
      );
    }

    await pool.request()
      .input('id', sql.NVarChar(100), id)
      .query(`
        UPDATE jobs
        SET self_collected_at = GETDATE(),
            status = 'COMPLETED',
            updated_at = GETDATE()
        WHERE id = @id
      `);

    return NextResponse.json({
      success: true,
      data: { id, status: 'COMPLETED' },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[jobs self-collect picked]', error);
    return NextResponse.json({ success: false, error: 'Failed to mark self-collected' }, { status: 500 });
  }
}
