import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { getReadPool, getPool, sql } from '@/lib/db';
import { requireModuleCreate } from '@/server/accessControl';
import { logActionAudit } from '@/server/audit';
import { OPTION_KIND_META, OPTION_KINDS, OPTION_NAME_MAX, sameOptionName } from '@/lib/limousineTrip';
import { isMissingTable, LIMOUSINE_WRITE_ROLES, MISSING_TABLE_ERROR } from '@/server/limousineOptions';

const kindSchema = z.enum(OPTION_KINDS);

// GET ?kind=DRIVER|VEHICLE|SOURCE — the whole list (small, picked from in-form).
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    const kind = kindSchema.safeParse(request.nextUrl.searchParams.get('kind'));
    if (!kind.success) return NextResponse.json({ success: false, error: `kind must be one of ${OPTION_KINDS.join(', ')}` }, { status: 400 });

    const pool = await getReadPool();
    const result = await pool.request()
      .input('kind', sql.NVarChar(20), kind.data)
      .query('SELECT id, name FROM dbo.fc_limousine_options WHERE kind = @kind ORDER BY name');
    return NextResponse.json({ success: true, data: result.recordset });
  } catch (error) {
    if (isMissingTable(error)) return NextResponse.json({ success: false, error: MISSING_TABLE_ERROR }, { status: 503 });
    console.error('[limousine options GET]', error);
    return NextResponse.json({ success: false, error: 'Failed to load options' }, { status: 500 });
  }
}

const createSchema = z.object({
  kind: kindSchema,
  name: z.string().trim().min(1, 'Name is required').max(OPTION_NAME_MAX).regex(/^[^\r\n]+$/, 'Name must be one line')
    .transform((v) => v.replace(/\s+/g, ' ')),
}).refine((b) => b.name.length <= OPTION_KIND_META[b.kind].max, {
  message: 'Vehicle must be 50 characters or fewer',
});

// POST { kind, name } — add to the list. Idempotent on a case-insensitive
// match: an existing row is returned instead of a duplicate.
export async function POST(request: NextRequest) {
  try {
    const user = await requireModuleCreate(request, 'limousine', { legacyRoles: LIMOUSINE_WRITE_ROLES });
    const parsed = createSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message || 'Invalid option' }, { status: 400 });
    const { kind, name } = parsed.data;

    const pool = await getPool();
    const existing = await pool.request()
      .input('kind', sql.NVarChar(20), kind)
      .query<{ id: string; name: string }>('SELECT id, name FROM dbo.fc_limousine_options WHERE kind = @kind');
    const match = existing.recordset.find((r) => sameOptionName(r.name, name));
    if (match) return NextResponse.json({ success: true, data: match });

    const inserted = await pool.request()
      .input('kind', sql.NVarChar(20), kind)
      .input('name', sql.NVarChar(OPTION_NAME_MAX), name)
      .input('created_by', sql.Int, user.userId)
      .query<{ id: string; name: string }>(`
        INSERT INTO dbo.fc_limousine_options (kind, name, created_by)
        OUTPUT INSERTED.id, INSERTED.name
        VALUES (@kind, @name, @created_by)
      `);
    const row = inserted.recordset[0];

    logActionAudit(user, {
      action: 'CREATE', module: 'limousine', recordTable: 'fc_limousine_options', recordId: String(row.id),
      summary: `Added ${OPTION_KIND_META[kind].noun} "${name}" to ${OPTION_KIND_META[kind].list}`,
    }).catch((e) => console.error('[limousine options POST] audit failed:', e));

    return NextResponse.json({ success: true, data: row }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    if (isMissingTable(error)) return NextResponse.json({ success: false, error: MISSING_TABLE_ERROR }, { status: 503 });
    console.error('[limousine options POST]', error);
    return NextResponse.json({ success: false, error: 'Failed to add option' }, { status: 500 });
  }
}
