import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError, requireRole } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { getReadPool, getPool, sql } from '@/lib/db';
import type { Role } from '@/types/auth';

const READ_ROLES: Role[] = ['super_admin', 'branch_manager', 'cce', 'finance'];

interface TypeRow {
  id: number;
  label: string;
  seq: number;
  active: boolean;
}

async function listTypes(): Promise<TypeRow[]> {
  const pool = await getReadPool();
  const result = await pool.request().query(`
    SELECT id, label, seq, active FROM fc_timesheet_incentive_types
    ORDER BY seq ASC, label ASC
  `);
  return result.recordset.map((r) => ({
    id: Number(r.id),
    label: String(r.label),
    seq: Number(r.seq),
    active: r.active === true || r.active === 1,
  }));
}

/**
 * GET /api/settings/incentive-types
 *
 * Incentive-type catalogue behind the Employee Monthly Time Record's type
 * dropdown. Read-open to incentives viewers (the dropdown needs it); writes
 * are super_admin-only, matching /api/settings/incentive-rules.
 */
export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, 'incentives', { legacyRoles: READ_ROLES });
    return NextResponse.json({ success: true, data: await listTypes() });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[settings/incentive-types GET]', error);
    return NextResponse.json({ success: false, error: 'Failed to load incentive types' }, { status: 500 });
  }
}

const putSchema = z.object({
  types: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(100),
        active: z.boolean().default(true),
      }),
    )
    .min(1)
    .max(50),
});

/**
 * PUT /api/settings/incentive-types — replace the catalogue wholesale (the
 * settings editor submits the full ordered list; seq = position).
 */
export async function PUT(request: NextRequest) {
  try {
    const user = await requireRole(request, ['super_admin']);

    const parsed = putSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid body' },
        { status: 400 },
      );
    }
    // Duplicate labels would violate the unique constraint mid-insert.
    const labels = parsed.data.types.map((t) => t.label.toLowerCase());
    if (new Set(labels).size !== labels.length) {
      return NextResponse.json({ success: false, error: 'Duplicate incentive type labels' }, { status: 400 });
    }

    const pool = await getPool();
    await pool.request().query('DELETE FROM fc_timesheet_incentive_types');
    for (let i = 0; i < parsed.data.types.length; i++) {
      const t = parsed.data.types[i];
      await pool
        .request()
        .input('label', sql.NVarChar(100), t.label)
        .input('seq', sql.Int, i + 1)
        .input('active', sql.Bit, t.active)
        .input('uid', sql.Int, user.userId)
        .query(`
          INSERT INTO fc_timesheet_incentive_types (label, seq, active, updated_by_user_id)
          VALUES (@label, @seq, @active, @uid)
        `);
    }

    return NextResponse.json({ success: true, data: await listTypes() });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[settings/incentive-types PUT]', error);
    return NextResponse.json({ success: false, error: 'Failed to save incentive types' }, { status: 500 });
  }
}
