import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getUserFromRequest } from '@/lib/auth';
import { getPool, getReadPool, sql } from '@/lib/db';
import { SUBCON_RATE_FIELDS, subconRateValuesSchema, type LimousineSubcon, type SubconRateValues } from '@/lib/limousineSubconRates';
import { CHAUFFEUR_LOG_FIELDS, diffCells, diffMalaysia, diffMatrix, RATE_LOG_PERIOD_LABEL, type RateChange } from '@/lib/limousineRateLog';
import { writeRateChanges } from '@/server/limousineRateLog';
import { requireModuleAction } from '@/server/accessControl';
import { logActionAudit } from '@/server/audit';
import { readSubconRateValues, replaceSubconRateValues } from '@/server/limousineAccountMasterRates';
import { LIMOUSINE_WRITE_ROLES } from '@/server/limousineOptions';
import { subconsFail } from '@/server/limousineSubcons';

type RouteContext = { params: Promise<{ subconId: string }> };
const idSchema = z.string().uuid();
const updateSchema = z.object({ rates: subconRateValuesSchema });

const invalidId = () => NextResponse.json({ success: false, error: 'Invalid subcon id' }, { status: 400 });
/** Rate Log: every changed cell of a subcon's sheet ("Subcon Rates - {subcon} - Normal Period - {vehicle} - Transfer"). */
function subconChanges(name: string, before: SubconRateValues | null, after: SubconRateValues | null): RateChange[] {
  const chauffeur = diffCells(['Subcon Rates', name, 'Chauffeur Hourly Rates'], before?.chauffeur, after?.chauffeur, CHAUFFEUR_LOG_FIELDS);
  return [...(['standard', 'peak'] as const).flatMap((set) => {
    const prefix = ['Subcon Rates', name, RATE_LOG_PERIOD_LABEL[set]];
    const malaysia = set === 'standard' ? 'malaysia' : 'peakMalaysia';
    return [
      ...diffMatrix(prefix, before?.[set] ?? [], after?.[set] ?? [], SUBCON_RATE_FIELDS, { complete: true }),
      ...diffMalaysia([...prefix, 'Malaysia Disposal'], before?.[malaysia], after?.[malaysia]),
    ];
  }), ...chauffeur];
}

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
    const rates = await readSubconRateValues(pool.request(), subconId);
    return NextResponse.json({ success: true, data: { ...subcon, rates } });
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
      const before = await readSubconRateValues(new sql.Request(tx), subconId);
      await replaceSubconRateValues(tx, subconId, rates);
      await writeRateChanges(tx, user, 'SUBCON', subconChanges(subcon.name, before, rates));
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
    const tx = new sql.Transaction(pool);
    await tx.begin();
    let subcon: LimousineSubcon | undefined;
    try {
      // The sheet as it was, so the Rate Log shows every rate removed with the subcon.
      const before = await readSubconRateValues(new sql.Request(tx), subconId);
      const deleted = await new sql.Request(tx).input('id', sql.UniqueIdentifier, subconId)
        .query<LimousineSubcon>('DELETE FROM dbo.fc_limousine_subcons OUTPUT DELETED.id, DELETED.name WHERE id = @id');
      subcon = deleted.recordset[0];
      if (!subcon) {
        await tx.rollback();
        return notFound();
      }
      await writeRateChanges(tx, user, 'SUBCON', subconChanges(subcon.name, before, null));
      await tx.commit();
    } catch (error) {
      await tx.rollback().catch((rollbackError) => console.error('[limousine subcons DELETE] rollback failed:', rollbackError));
      throw error;
    }
    logActionAudit(user, {
      action: 'DELETE', module: 'limousine', recordTable: 'fc_limousine_subcons', recordId: subconId,
      summary: `Deleted subcon "${subcon.name}" and its rates`,
    }).catch((error) => console.error('[limousine subcons DELETE] audit failed:', error));
    return NextResponse.json({ success: true });
  } catch (error) {
    return subconsFail(error, 'delete subcon');
  }
}
