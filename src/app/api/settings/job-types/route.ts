import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole, getUserFromRequest, AuthError } from '@/lib/auth';
import { getReadPool, getPool, sql } from '@/lib/db';

/** Default Job Type options — seeded once when fc_job_types is created. */
const DEFAULT_JOB_TYPES = [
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
];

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
  // Seed defaults only while the table is empty — admin edits stay untouched.
  const count = await pool.request().query('SELECT COUNT(*) AS cnt FROM fc_job_types');
  if (Number(count.recordset[0]?.cnt ?? 0) === 0) {
    for (let i = 0; i < DEFAULT_JOB_TYPES.length; i++) {
      await pool.request()
        .input('label', sql.NVarChar(100), DEFAULT_JOB_TYPES[i])
        .input('order', sql.Int, i + 1)
        .query('INSERT INTO fc_job_types (label, sort_order) VALUES (@label, @order)');
    }
  }
  tableEnsured = true;
}

/** GET — job type options, in admin-defined order. Any authenticated user
 *  (the Add/Edit Job forms need it). */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    await ensureTable();
    const pool = await getReadPool();
    const result = await pool.request().query('SELECT id, label FROM fc_job_types ORDER BY sort_order, label');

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
});

/** POST — add a job type (appends to the end of the list). Admin only. */
export async function POST(request: NextRequest) {
  try {
    await requireRole(request, ['super_admin']);

    const parsed = createSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message ?? 'Invalid payload' }, { status: 400 });
    }
    const label = parsed.data.label;

    await ensureTable();
    const pool = await getPool();
    const dup = await pool.request()
      .input('label', sql.NVarChar(100), label)
      .query('SELECT 1 FROM fc_job_types WHERE label = @label');
    if (dup.recordset.length > 0) {
      return NextResponse.json({ success: false, error: 'Job type already exists' }, { status: 409 });
    }

    await pool.request()
      .input('label', sql.NVarChar(100), label)
      .query('INSERT INTO fc_job_types (label, sort_order) SELECT @label, ISNULL(MAX(sort_order), 0) + 1 FROM fc_job_types');

    return NextResponse.json({ success: true }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
