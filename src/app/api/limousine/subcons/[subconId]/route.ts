import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getUserFromRequest } from '@/lib/auth';
import { getPool, getReadPool, sql } from '@/lib/db';
import { subconRateValuesSchema, type LimousineSubcon } from '@/lib/limousineSubconRates';
import { emptyAccountMasterRateValues } from '@/lib/limousineAccountRates';
import { requireModuleAction } from '@/server/accessControl';
import { logActionAudit } from '@/server/audit';
import { readAccountMasterRateValues, replaceAccountMasterRateValues, SUBCON_RATE_TABLES } from '@/server/limousineAccountMasterRates';
import { LIMOUSINE_WRITE_ROLES } from '@/server/limousineOptions';
import { subconsFail } from '@/server/limousineSubcons';

type RouteContext = { params: Promise<{ subconId: string }> };
const idSchema = z.string().uuid();
const updateSchema = z.object({ rates: subconRateValuesSchema });

const invalidId = () => NextResponse.json({ success: false, error: 'Invalid subcon id' }, { status: 400 });
const notFound = () => NextResponse.json({ success: false, error: 'Subcon not found' }, { status: 404 });

// GET — the subcon and its rate sheet.
export async function GET(request: NextRequest, { params }: RouteContext) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    const { subconId } = await params;
    if (!idSchema.safeParse(subconId).success) return invalidId();
    const pool = await getReadPool();
    const found = await pool.request().input('id', sql.UniqueIdentifier, subconId)
      .query<LimousineSubcon>('SELECT id, name FROM dbo.fc_limousine_subcons WHERE id = @id');
    const subcon = found.recordset[0];
    if (!subcon) return notFound();
    const { standard, peak, malaysia, additionalCharges } = await readAccountMasterRateValues(pool.request(), subconId, SUBCON_RATE_TABLES);
    return NextResponse.json({ success: true, data: { ...subcon, rates: { standard, peak, malaysia, additionalCharges } } });
  } catch (error) {
    return subconsFail(error, 'load Subcon rates');
  }
}

// PUT { rates } — replace the subcon's rate sheet.
export async function PUT(request: NextRequest, { params }: RouteContext) {
  try {
    const user = await requireModuleAction(request, 'limousine', 'rates', { legacyRoles: LIMOUSINE_WRITE_ROLES });
    const { subconId } = await params;
    if (!idSchema.safeParse(subconId).success) return invalidId();
    const parsed = updateSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message || 'Invalid Subcon rates' }, { status: 400 });
    const { rates } = parsed.data;
    const pool = await getPool();
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      const updated = await new sql.Request(tx)
        .input('id', sql.UniqueIdentifier, subconId)
        .input('updated_by', sql.Int, user.userId)
        .query<LimousineSubcon>(`
          UPDATE dbo.fc_limousine_subcons
          SET updated_by = @updated_by, updated_at = GETDATE()
          OUTPUT INSERTED.id, INSERTED.name
          WHERE id = @id
        `);
      const subcon = updated.recordset[0];
      if (!subcon) {
        await tx.rollback();
        return notFound();
      }
      // Subcons carry no Chauffeur rates — always saved blank.
      const { chauffeur } = emptyAccountMasterRateValues();
      await replaceAccountMasterRateValues(tx, subconId, { ...rates, chauffeur }, SUBCON_RATE_TABLES);
      await tx.commit();
      logActionAudit(user, {
        action: 'UPDATE', module: 'limousine', recordTable: 'fc_limousine_subcons', recordId: subconId,
        newValue: JSON.stringify(rates),
        summary: `Updated Subcon rates for ${subcon.name}`,
      }).catch((error) => console.error('[limousine subcons PUT] audit failed:', error));
      return NextResponse.json({ success: true });
    } catch (error) {
      await tx.rollback().catch((rollbackError) => console.error('[limousine subcons PUT] rollback failed:', rollbackError));
      throw error;
    }
  } catch (error) {
    return subconsFail(error, 'save Subcon rates');
  }
}

// DELETE — remove the subcon; its rate rows cascade.
export async function DELETE(request: NextRequest, { params }: RouteContext) {
  try {
    const user = await requireModuleAction(request, 'limousine', 'rates', { legacyRoles: LIMOUSINE_WRITE_ROLES });
    const { subconId } = await params;
    if (!idSchema.safeParse(subconId).success) return invalidId();
    const pool = await getPool();
    const deleted = await pool.request().input('id', sql.UniqueIdentifier, subconId)
      .query<LimousineSubcon>('DELETE FROM dbo.fc_limousine_subcons OUTPUT DELETED.id, DELETED.name WHERE id = @id');
    const subcon = deleted.recordset[0];
    if (!subcon) return notFound();
    logActionAudit(user, {
      action: 'DELETE', module: 'limousine', recordTable: 'fc_limousine_subcons', recordId: subconId,
      summary: `Deleted subcon "${subcon.name}" and its rates`,
    }).catch((error) => console.error('[limousine subcons DELETE] audit failed:', error));
    return NextResponse.json({ success: true });
  } catch (error) {
    return subconsFail(error, 'delete subcon');
  }
}
