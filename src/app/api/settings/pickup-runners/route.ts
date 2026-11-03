import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole, getUserFromRequest, AuthError } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';
import { withoutServiceAccounts } from '@/server/people/serviceAccounts';

let tableEnsured = false;
async function ensureTable() {
  if (tableEnsured) return;
  const pool = await getPool();
  await pool.request().query(`
    IF NOT EXISTS (SELECT 1 FROM sysobjects WHERE name = 'fc_pickup_runners' AND xtype = 'U')
    BEGIN
      CREATE TABLE fc_pickup_runners (
        id INT IDENTITY(1,1) PRIMARY KEY,
        name NVARCHAR(100) NOT NULL UNIQUE,
        active BIT NOT NULL DEFAULT 1,
        created_at DATETIME2 NOT NULL DEFAULT GETDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETDATE()
      );
      CREATE INDEX IX_fc_pickup_runners_active ON fc_pickup_runners(active);
    END
  `);
  tableEnsured = true;
}

const createSchema = z.object({
  name: z.string().trim().min(1).max(100),
});

// GET — list CCR/SRT team members (any authenticated user, used by the
// Command Center "Pick Up By" dropdown). Sourced from active web users whose
// roles include ccr or srt, so the dropdown always matches the CCR/SRT roster
// in Settings — the legacy fc_pickup_runners list is no longer read here.
// SQL predicate for "user holds role r" across the single `role` column and
// the CSV `roles` column. Role names are constants here, never user input.
const hasRole = (r: 'ccr' | 'srt') =>
  `(role = '${r}' OR ',' + COALESCE(roles, '') + ',' LIKE '%,${r},%')`;

// ?crew=1 tightens the filter to the CCR/SRT field crew — users holding BOTH
// roles (the Recovery/Breakdown Job PIC pick). Either-role users (e.g. office
// CCRs) stay out of that list.
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const crewOnly = request.nextUrl.searchParams.get('crew') === '1';
    // ?role=srt narrows to SRT-role holders only — the Breakdown-lane assign
    // flow dispatches to the SRT crew, never office CCRs.
    const srtOnly = request.nextUrl.searchParams.get('role') === 'srt';
    const roleFilter = srtOnly
      ? hasRole('srt')
      : crewOnly
        ? `${hasRole('ccr')} AND ${hasRole('srt')}`
        : `(${hasRole('ccr')} OR ${hasRole('srt')})`;

    const pool = await getPool();
    const result = await pool.request().query(`
      SELECT id, COALESCE(NULLIF(LTRIM(RTRIM(full_name)), ''), email) AS name,
        COALESCE(NULLIF(LTRIM(RTRIM(phone)), ''), NULL) AS phone,
        email
      FROM users
      WHERE status = 'active'
        AND ${roleFilter}
      ORDER BY name ASC
    `);
    // Service / test logins never appear in a people picker.
    const data = withoutServiceAccounts(result.recordset, (r) => ({ email: r.email, name: r.name }));
    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error('[pickup-runners GET]', error);
    return NextResponse.json({ success: false, error: 'Failed to load runners' }, { status: 500 });
  }
}

// POST — add new runner (super_admin only)
export async function POST(request: NextRequest) {
  try {
    await requireRole(request, ['super_admin']);

    const body = await request.json().catch(() => null);
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    await ensureTable();
    const pool = await getPool();

    // Check for existing (case-insensitive)
    const existing = await pool
      .request()
      .input('name', sql.NVarChar(100), parsed.data.name)
      .query(`SELECT id, active FROM fc_pickup_runners WHERE LOWER(name) = LOWER(@name)`);

    if (existing.recordset.length > 0) {
      const row = existing.recordset[0];
      if (row.active) {
        return NextResponse.json({ success: false, error: 'Runner with this name already exists' }, { status: 409 });
      }
      // Reactivate
      await pool
        .request()
        .input('id', sql.Int, row.id)
        .query(`UPDATE fc_pickup_runners SET active = 1, updated_at = GETDATE() WHERE id = @id`);
      return NextResponse.json({ success: true, data: { id: row.id, name: parsed.data.name, reactivated: true } });
    }

    const insert = await pool
      .request()
      .input('name', sql.NVarChar(100), parsed.data.name)
      .query(
        `INSERT INTO fc_pickup_runners (name) OUTPUT INSERTED.id VALUES (@name)`,
      );

    return NextResponse.json(
      { success: true, data: { id: insert.recordset[0].id, name: parsed.data.name } },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[pickup-runners POST]', error);
    return NextResponse.json({ success: false, error: 'Failed to add runner' }, { status: 500 });
  }
}
