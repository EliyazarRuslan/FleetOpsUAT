import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError, requireRole } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { getReadPool, getPool, sql } from '@/lib/db';
import type { Role } from '@/types/auth';

const READ_ROLES: Role[] = ['super_admin', 'branch_manager', 'cce', 'finance'];

/** Which incentive table on the record sheet a type belongs to. */
const CATEGORIES = ['DETAILING', 'RECOVERY'] as const;
type IncentiveCategory = (typeof CATEGORIES)[number];
const categorySchema = z.enum(CATEGORIES);

const CATEGORY_MIGRATION = 'scripts/add-incentive-types-category.ts';

interface TypeRow {
  id: number;
  category: IncentiveCategory;
  label: string;
  seq: number;
  active: boolean;
}

/** `category` arrives via scripts/add-incentive-types-category.ts — may lag the code. */
async function hasCategoryColumn(pool: Awaited<ReturnType<typeof getReadPool>>): Promise<boolean> {
  const r = await pool.request().query(`
    SELECT 1 AS ok FROM sys.columns
    WHERE object_id = OBJECT_ID('fc_timesheet_incentive_types') AND name = 'category'
  `);
  return r.recordset.length > 0;
}

async function listTypes(): Promise<TypeRow[]> {
  const pool = await getReadPool();
  const withCategory = await hasCategoryColumn(pool);
  if (!withCategory) {
    console.error(`[settings/incentive-types] category column missing — run ${CATEGORY_MIGRATION}`);
  }
  // Pre-migration rows are all DETAILING (the RECOVERY table then falls back
  // to its stock list client-side).
  const categoryExpr = withCategory ? 'category' : "'DETAILING' AS category";
  const result = await pool.request().query(`
    SELECT id, ${categoryExpr}, label, seq, active FROM fc_timesheet_incentive_types
    ORDER BY category ASC, seq ASC, label ASC
  `);
  return result.recordset.map((r) => ({
    id: Number(r.id),
    category: String(r.category).toUpperCase() === 'RECOVERY' ? 'RECOVERY' : 'DETAILING',
    label: String(r.label),
    seq: Number(r.seq),
    active: r.active === true || r.active === 1,
  }));
}

/**
 * GET /api/settings/incentive-types
 *
 * Incentive-type catalogue behind the Employee Monthly Time Record's type
 * dropdowns — every row carries its `category` (DETAILING / RECOVERY) and
 * consumers filter. Read-open to incentives viewers (the dropdown needs it);
 * writes are super_admin-only, matching /api/settings/incentive-rules.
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
  category: categorySchema,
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
 * PUT /api/settings/incentive-types — replace ONE category's list wholesale
 * (the settings editor submits that table's full ordered list; seq =
 * position). The other category's rows are untouched.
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
    const { category, types } = parsed.data;
    // Duplicate labels would violate the (category, label) unique key mid-insert.
    const labels = types.map((t) => t.label.toLowerCase());
    if (new Set(labels).size !== labels.length) {
      return NextResponse.json({ success: false, error: 'Duplicate incentive type labels' }, { status: 400 });
    }

    const pool = await getPool();
    if (!(await hasCategoryColumn(pool))) {
      console.error(`[settings/incentive-types PUT] category column missing — run ${CATEGORY_MIGRATION}`);
      return NextResponse.json(
        { success: false, error: 'Incentive types are not split by table yet — ask an admin to run the category migration.' },
        { status: 503 },
      );
    }

    await pool
      .request()
      .input('cat', sql.NVarChar(20), category)
      .query('DELETE FROM fc_timesheet_incentive_types WHERE category = @cat');
    for (let i = 0; i < types.length; i++) {
      const t = types[i];
      await pool
        .request()
        .input('cat', sql.NVarChar(20), category)
        .input('label', sql.NVarChar(100), t.label)
        .input('seq', sql.Int, i + 1)
        .input('active', sql.Bit, t.active)
        .input('uid', sql.Int, user.userId)
        .query(`
          INSERT INTO fc_timesheet_incentive_types (category, label, seq, active, updated_by_user_id)
          VALUES (@cat, @label, @seq, @active, @uid)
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
