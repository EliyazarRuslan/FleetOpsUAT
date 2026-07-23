import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole, AuthError } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';

/** PATCH — rename a job type. Existing jobs keep their stored text
 *  (job_type is free text on the job row). Admin only. */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireRole(request, ['super_admin']);

    const { id } = await params;
    const typeId = parseInt(id);
    if (isNaN(typeId)) return NextResponse.json({ success: false, error: 'Invalid id' }, { status: 400 });

    const parsed = z.object({ label: z.string().trim().min(2).max(100) }).safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: 'label (2-100 chars) required' }, { status: 400 });
    }

    const pool = await getPool();
    const result = await pool.request()
      .input('id', sql.Int, typeId)
      .input('label', sql.NVarChar(100), parsed.data.label)
      .query('UPDATE fc_job_types SET label = @label WHERE id = @id');
    if ((result.rowsAffected[0] ?? 0) === 0) {
      return NextResponse.json({ success: false, error: 'Job type not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

/** DELETE — remove a job type from the dropdown. Existing jobs keep their
 *  stored text. Admin only. */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireRole(request, ['super_admin']);

    const { id } = await params;
    const typeId = parseInt(id);
    if (isNaN(typeId)) return NextResponse.json({ success: false, error: 'Invalid id' }, { status: 400 });

    const pool = await getPool();
    const result = await pool.request()
      .input('id', sql.Int, typeId)
      .query('DELETE FROM fc_job_types WHERE id = @id');
    if ((result.rowsAffected[0] ?? 0) === 0) {
      return NextResponse.json({ success: false, error: 'Job type not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
