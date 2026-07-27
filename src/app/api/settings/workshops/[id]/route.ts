import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole, AuthError } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';

/** PATCH — rename a workshop and/or flip its ACTIVE/INACTIVE status.
 *  There is deliberately NO DELETE — records are never removed, only
 *  deactivated (INACTIVE rows drop out of the form suggestion lists but
 *  stay on file). Existing jobs keep their stored text either way.
 *  Admin only. */
const patchSchema = z
  .object({
    label: z.string().trim().min(2).max(150).optional(),
    status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
  })
  .refine((v) => v.label !== undefined || v.status !== undefined, { message: 'label or status required' });

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireRole(request, ['super_admin']);

    const { id } = await params;
    const workshopId = parseInt(id);
    if (isNaN(workshopId)) return NextResponse.json({ success: false, error: 'Invalid id' }, { status: 400 });

    const parsed = patchSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message ?? 'Invalid payload' }, { status: 400 });
    }

    const sets: string[] = [];
    const pool = await getPool();
    const req = pool.request().input('id', sql.Int, workshopId);
    if (parsed.data.label !== undefined) {
      sets.push('label = @label');
      req.input('label', sql.NVarChar(150), parsed.data.label);
    }
    if (parsed.data.status !== undefined) {
      sets.push('status = @status');
      req.input('status', sql.NVarChar(10), parsed.data.status);
    }

    const result = await req.query(`UPDATE fc_workshops SET ${sets.join(', ')} WHERE id = @id`);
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
