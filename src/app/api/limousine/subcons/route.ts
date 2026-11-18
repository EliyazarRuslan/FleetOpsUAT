import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getUserFromRequest } from '@/lib/auth';
import { getPool, getReadPool, sql } from '@/lib/db';
import { sameSubconName, SUBCON_NAME_MAX, type LimousineSubcon } from '@/lib/limousineSubconRates';
import { requireModuleAction } from '@/server/accessControl';
import { logActionAudit } from '@/server/audit';
import { LIMOUSINE_WRITE_ROLES } from '@/server/limousineOptions';
import { subconsFail } from '@/server/limousineSubcons';

const createSchema = z.object({
  name: z.string().trim().min(1, 'Enter a subcon name').max(SUBCON_NAME_MAX),
});

// GET — every subcon, A–Z (a short list, searched in the picker).
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    const pool = await getReadPool();
    const result = await pool.request().query<LimousineSubcon>('SELECT id, name FROM dbo.fc_limousine_subcons ORDER BY name');
    return NextResponse.json({ success: true, data: result.recordset });
  } catch (error) {
    return subconsFail(error, 'load subcons');
  }
}

// POST { name } — add a subcon. Idempotent on a case-insensitive match.
export async function POST(request: NextRequest) {
  try {
    const user = await requireModuleAction(request, 'limousine', 'rates', { legacyRoles: LIMOUSINE_WRITE_ROLES });
    const parsed = createSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message || 'Invalid subcon' }, { status: 400 });
    const name = parsed.data.name.replace(/\s+/g, ' ');
    const pool = await getPool();
    const existing = await pool.request().query<LimousineSubcon>('SELECT id, name FROM dbo.fc_limousine_subcons');
    const match = existing.recordset.find((row) => sameSubconName(row.name, name));
    if (match) return NextResponse.json({ success: true, data: match });
    const inserted = await pool.request()
      .input('name', sql.NVarChar(SUBCON_NAME_MAX), name)
      .input('created_by', sql.Int, user.userId)
      .query<LimousineSubcon>(`
        INSERT INTO dbo.fc_limousine_subcons (name, created_by, updated_by)
        OUTPUT INSERTED.id, INSERTED.name
        VALUES (@name, @created_by, @created_by)
      `);
    const row = inserted.recordset[0];
    logActionAudit(user, {
      action: 'CREATE', module: 'limousine', recordTable: 'fc_limousine_subcons', recordId: row.id,
      summary: `Added subcon "${row.name}"`,
    }).catch((error) => console.error('[limousine subcons POST] audit failed:', error));
    return NextResponse.json({ success: true, data: row }, { status: 201 });
  } catch (error) {
    return subconsFail(error, 'add subcon');
  }
}
