import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole, AuthError } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';

/** PATCH — rename a workshop. Existing jobs keep their stored text
 *  (workshop is free text inside workshop_scopes). Admin only. */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireRole(request, ['super_admin']);

    const { id } = await params;
    const workshopId = parseInt(id);
    if (isNaN(workshopId)) return NextResponse.json({ success: false, error: 'Invalid id' }, { status: 400 });

    const parsed = z.object({ label: z.string().trim().min(2).max(150) }).safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: 'label (2-150 chars) required' }, { status: 400 });
    }

    const pool = await getPool();
    const result = await pool.request()
      .input('id', sql.Int, workshopId)
      .input('label', sql.NVarChar(150), parsed.data.label)
      .query('UPDATE fc_workshops SET label = @label WHERE id = @id');
    if ((result.rowsAffected[0] ?? 0) === 0) {
      return NextResponse.json({ success: false, error: 'Workshop not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

/** DELETE — remove a workshop from the suggestion list. Existing jobs keep
 *  their stored text. Admin only. */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireRole(request, ['super_admin']);

    const { id } = await params;
    const workshopId = parseInt(id);
    if (isNaN(workshopId)) return NextResponse.json({ success: false, error: 'Invalid id' }, { status: 400 });

    const pool = await getPool();
    const result = await pool.request()
      .input('id', sql.Int, workshopId)
      .query('DELETE FROM fc_workshops WHERE id = @id');
    if ((result.rowsAffected[0] ?? 0) === 0) {
      return NextResponse.json({ success: false, error: 'Workshop not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
