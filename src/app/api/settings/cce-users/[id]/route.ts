import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole, AuthError } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';

const editSchema = z.object({
  fullName: z.string().trim().min(1, 'Full name is required').max(150),
  cce: z.string().trim().max(100).optional().nullable(),
  email: z.string().trim().max(200).optional().nullable(),
  mobile: z.string().trim().max(50).optional().nullable(),
  workPhone: z.string().trim().max(50).optional().nullable(),
}).partial();

const COLUMNS: Record<string, string> = {
  fullName: 'full_name',
  cce: 'cce',
  email: 'email',
  mobile: 'mobile',
  workPhone: 'work_phone',
};

// PATCH — edit CCE user (super_admin only)
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireRole(request, ['super_admin']);

    const { id } = await params;
    const userId = parseInt(id);
    if (isNaN(userId)) return NextResponse.json({ success: false, error: 'Invalid id' }, { status: 400 });

    const body = await request.json().catch(() => null);
    const parsed = editSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    const pool = await getPool();
    const req = pool.request().input('id', sql.Int, userId);
    const set: string[] = [];
    let i = 0;
    for (const [key, value] of Object.entries(parsed.data)) {
      const col = COLUMNS[key];
      if (!col) continue;
      const p = `p${i++}`;
      set.push(`${col} = @${p}`);
      const v = value == null ? null : String(value).trim();
      req.input(p, key === 'fullName' ? sql.NVarChar(150) : sql.NVarChar(200), v || (key === 'fullName' ? '' : null));
    }
    if (set.length === 0) return NextResponse.json({ success: false, error: 'No fields to update' }, { status: 400 });

    set.push('updated_at = GETDATE()');
    await req.query(`UPDATE fc_cce_users SET ${set.join(', ')} WHERE id = @id`);

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[cce-users PATCH]', error);
    return NextResponse.json({ success: false, error: 'Failed to update CCE user' }, { status: 500 });
  }
}

// DELETE — soft-delete (deactivate)
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireRole(request, ['super_admin']);

    const { id } = await params;
    const userId = parseInt(id);
    if (isNaN(userId)) return NextResponse.json({ success: false, error: 'Invalid id' }, { status: 400 });

    const pool = await getPool();
    await pool.request()
      .input('id', sql.Int, userId)
      .query(`UPDATE fc_cce_users SET active = 0, updated_at = GETDATE() WHERE id = @id`);

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[cce-users DELETE]', error);
    return NextResponse.json({ success: false, error: 'Failed to remove CCE user' }, { status: 500 });
  }
}
