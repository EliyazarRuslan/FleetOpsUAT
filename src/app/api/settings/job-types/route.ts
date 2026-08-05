import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole, getUserFromRequest, AuthError } from '@/lib/auth';
import { getReadPool, getPool, sql } from '@/lib/db';

/** Job type lists are split by category: the detailing planner's Add/Edit
 *  forms suggest DETAILING types; the Recovery/Breakdown flow suggests
 *  RECOVERY types. Labels stay globally unique (single UNIQUE constraint). */
const JOB_TYPE_CATEGORIES = ['DETAILING', 'RECOVERY'] as const;
type JobTypeCategory = (typeof JOB_TYPE_CATEGORIES)[number];

/** Default options per category — seeded only while that list is empty. */
const DEFAULT_JOB_TYPES: Record<JobTypeCategory, string[]> = {
  DETAILING: [
    'Pickup Staff',
    'Pump Petrol',
    'Inspection',
    'Send/Transfer Workshop',
    'Ad-Hoc Job (Add Remarks)',
    'Servicing',
    'Collection of Vehicle',
    'Returning of Vehicle',
    'Open Rental',
    'Close Rental',
    'Cancellation of Detail',
    'Breakdown',
  ],
  RECOVERY: [
    'Towing',
    'Jump Start',
    'Tyre Change',
    'Battery Replacement',
    'On-Site Repair',
    'Accident Recovery',
  ],
};

let tableEnsured = false;
async function ensureTable(): Promise<void> {
  if (tableEnsured) return;
  const pool = await getPool();
  await pool.request().query(`
    IF NOT EXISTS (SELECT 1 FROM sysobjects WHERE name = 'fc_job_types' AND xtype = 'U')
    BEGIN
      CREATE TABLE fc_job_types (
        id INT IDENTITY(1,1) PRIMARY KEY,
        label NVARCHAR(100) NOT NULL UNIQUE,
        sort_order INT NOT NULL DEFAULT 0,
        created_at DATETIME2 NOT NULL DEFAULT GETDATE()
      );
    END
  `);
  // Idempotent column add — pre-category rows are all detailing types.
  await pool.request().query(`
    IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('fc_job_types') AND name = 'category')
      ALTER TABLE fc_job_types ADD category NVARCHAR(20) NOT NULL CONSTRAINT DF_fc_job_types_category DEFAULT 'DETAILING';
  `);
  // Seed defaults only while a category's list is empty — admin edits stay untouched.
  for (const category of JOB_TYPE_CATEGORIES) {
    const count = await pool.request()
      .input('category', sql.NVarChar(20), category)
      .query('SELECT COUNT(*) AS cnt FROM fc_job_types WHERE category = @category');
    if (Number(count.recordset[0]?.cnt ?? 0) === 0) {
      const defaults = DEFAULT_JOB_TYPES[category];
      for (let i = 0; i < defaults.length; i++) {
        await pool.request()
          .input('label', sql.NVarChar(100), defaults[i])
          .input('order', sql.Int, i + 1)
          .input('category', sql.NVarChar(20), category)
          .query('INSERT INTO fc_job_types (label, sort_order, category) VALUES (@label, @order, @category)');
      }
    }
  }
  tableEnsured = true;
}

const categorySchema = z.enum(JOB_TYPE_CATEGORIES).default('DETAILING');

/** GET — job type options for one category (?category=DETAILING|RECOVERY,
 *  default DETAILING so existing consumers keep their list), in
 *  admin-defined order. Any authenticated user (the Add/Edit Job forms
 *  need it). */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const parsedCategory = categorySchema.safeParse(
      request.nextUrl.searchParams.get('category') ?? undefined,
    );
    if (!parsedCategory.success) {
      return NextResponse.json({ success: false, error: 'Invalid category' }, { status: 400 });
    }

    await ensureTable();
    const pool = await getReadPool();
    const result = await pool.request()
      .input('category', sql.NVarChar(20), parsedCategory.data)
      .query('SELECT id, label FROM fc_job_types WHERE category = @category ORDER BY sort_order, label');

    return NextResponse.json({
      success: true,
      data: result.recordset.map((r: Record<string, unknown>) => ({ id: Number(r.id), label: String(r.label) })),
    });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

const createSchema = z.object({
  label: z.string().trim().min(2, 'Job type too short').max(100, 'Job type too long'),
  category: categorySchema,
});

/** POST — add a job type (appends to the end of the list). Admin only. */
export async function POST(request: NextRequest) {
  try {
    await requireRole(request, ['super_admin']);

    const parsed = createSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message ?? 'Invalid payload' }, { status: 400 });
    }
    const { label, category } = parsed.data;

    await ensureTable();
    const pool = await getPool();
    // Labels are globally unique (one UNIQUE constraint spans both lists) —
    // name the other list in the error so the 409 isn't confusing.
    const dup = await pool.request()
      .input('label', sql.NVarChar(100), label)
      .query('SELECT category FROM fc_job_types WHERE label = @label');
    if (dup.recordset.length > 0) {
      const existingCategory = String(dup.recordset[0].category);
      const where = existingCategory === category ? 'this list' : `the ${existingCategory === 'RECOVERY' ? 'Recovery' : 'Detailing'} list`;
      return NextResponse.json({ success: false, error: `Job type already exists in ${where}` }, { status: 409 });
    }

    await pool.request()
      .input('label', sql.NVarChar(100), label)
      .input('category', sql.NVarChar(20), category)
      .query('INSERT INTO fc_job_types (label, sort_order, category) SELECT @label, ISNULL(MAX(sort_order), 0) + 1, @category FROM fc_job_types WHERE category = @category');

    return NextResponse.json({ success: true }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
