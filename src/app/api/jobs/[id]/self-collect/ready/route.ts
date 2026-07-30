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
    await requireModuleAction(request, 'self-collect', 'ready', { legacyRoles: SELF_COLLECT_ROLES });
    const { id } = await params;

    const pool = await getPool();
    const existing = await pool.request()
      .input('id', sql.NVarChar(100), id)
      .query('SELECT status FROM jobs WHERE id = @id');

    if (existing.recordset.length === 0) {
      return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
    }
    const currentStatus = existing.recordset[0].status as string;
    if (!['PENDING', 'IN_PROGRESS'].includes(currentStatus)) {
      return NextResponse.json(
        { success: false, error: `Cannot mark self-collect ready from status ${currentStatus}` },
        { status: 400 },
      );
    }

    const nextStatus = currentStatus === 'PENDING' ? 'IN_PROGRESS' : currentStatus;

    await pool.request()
      .input('id', sql.NVarChar(100), id)
      .input('status', sql.NVarChar(32), nextStatus)
      .query(`
        UPDATE jobs
        SET is_self_collect = 1,
            self_collect_ready_at = GETDATE(),
            status = @status,
            updated_at = GETDATE()
        WHERE id = @id
      `);

    return NextResponse.json({
      success: true,
      data: { id, status: nextStatus, is_self_collect: true },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[jobs self-collect ready]', error);
    return NextResponse.json({ success: false, error: 'Failed to mark self-collect ready' }, { status: 500 });
  }
}
