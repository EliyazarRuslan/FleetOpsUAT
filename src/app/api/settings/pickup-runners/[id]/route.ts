import { NextRequest, NextResponse } from 'next/server';
import { requireRole, AuthError } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';

// DELETE — soft-delete (deactivate) runner; keeps historical job PIC references intact
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireRole(request, ['super_admin']);

    const { id } = await params;
    const runnerId = parseInt(id);
    if (isNaN(runnerId)) return NextResponse.json({ success: false, error: 'Invalid id' }, { status: 400 });

    const pool = await getPool();
    await pool
      .request()
      .input('id', sql.Int, runnerId)
      .query(`UPDATE fc_pickup_runners SET active = 0, updated_at = GETDATE() WHERE id = @id`);

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[pickup-runners DELETE]', error);
    return NextResponse.json({ success: false, error: 'Failed to remove runner' }, { status: 500 });
  }
}
