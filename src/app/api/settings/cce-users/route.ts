import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole, getUserFromRequest, AuthError } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';

let tableEnsured = false;
async function ensureTable() {
  if (tableEnsured) return;
  const pool = await getPool();
  await pool.request().query(`
    IF NOT EXISTS (SELECT 1 FROM sysobjects WHERE name = 'fc_cce_users' AND xtype = 'U')
    BEGIN
      CREATE TABLE fc_cce_users (
        id INT IDENTITY(1,1) PRIMARY KEY,
        full_name NVARCHAR(150) NOT NULL,
        cce NVARCHAR(100) NULL,
        email NVARCHAR(200) NULL,
        mobile NVARCHAR(50) NULL,
        work_phone NVARCHAR(50) NULL,
        active BIT NOT NULL DEFAULT 1,
        created_at DATETIME2 NOT NULL DEFAULT GETDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETDATE()
      );
      CREATE INDEX IX_fc_cce_users_active ON fc_cce_users(active);
    END
  `);
  tableEnsured = true;
}

const SELECT = `SELECT id, full_name AS fullName, cce, email, mobile, work_phone AS workPhone, active FROM fc_cce_users`;

const createSchema = z.object({
  fullName: z.string().trim().min(1, 'Full name is required').max(150),
  cce: z.string().trim().max(100).optional().nullable(),
  email: z.string().trim().max(200).optional().nullable(),
  mobile: z.string().trim().max(50).optional().nullable(),
  workPhone: z.string().trim().max(50).optional().nullable(),
});

// GET — list active CCE users (any authenticated user; usable by dropdowns)
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    await ensureTable();
    const pool = await getPool();
    const result = await pool.request().query(`${SELECT} WHERE active = 1 ORDER BY full_name ASC`);
    return NextResponse.json({ success: true, data: result.recordset });
  } catch (error) {
    console.error('[cce-users GET]', error);
    return NextResponse.json({ success: false, error: 'Failed to load CCE users' }, { status: 500 });
  }
}

// POST — add CCE user (super_admin only)
export async function POST(request: NextRequest) {
  try {
    await requireRole(request, ['super_admin']);

    const body = await request.json().catch(() => null);
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }
    const d = parsed.data;

    await ensureTable();
    const pool = await getPool();
    const insert = await pool.request()
      .input('fullName', sql.NVarChar(150), d.fullName)
      .input('cce', sql.NVarChar(100), d.cce || null)
      .input('email', sql.NVarChar(200), d.email || null)
      .input('mobile', sql.NVarChar(50), d.mobile || null)
      .input('workPhone', sql.NVarChar(50), d.workPhone || null)
      .query(`
        INSERT INTO fc_cce_users (full_name, cce, email, mobile, work_phone)
        OUTPUT INSERTED.id
        VALUES (@fullName, @cce, @email, @mobile, @workPhone)
      `);

    return NextResponse.json({ success: true, data: { id: insert.recordset[0].id, ...d } }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[cce-users POST]', error);
    return NextResponse.json({ success: false, error: 'Failed to add CCE user' }, { status: 500 });
  }
}
