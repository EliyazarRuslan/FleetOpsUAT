import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';
import { requireModuleAction, requireModuleCreate } from '@/server/accessControl';
import { logActionAudit } from '@/server/audit';
import { isMissingTable, LIMOUSINE_WRITE_ROLES, MISSING_TABLE_ERROR } from '@/server/limousineOptions';

// DELETE — remove one entry from its dropdown list. Past bookings keep the
// name they were saved with (it lives in their notes), so this is safe.
// Vehicle types carry a rate card: removing one is a Rates action (the Rates
// section is the only UI offering it) and clears its rates in the same batch.
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireModuleCreate(request, 'limousine', { legacyRoles: LIMOUSINE_WRITE_ROLES });
    const id = z.string().uuid().safeParse((await params).id);
    if (!id.success) return NextResponse.json({ success: false, error: 'Invalid id' }, { status: 400 });

    const pool = await getPool();
    const existing = await pool.request()
      .input('id', sql.UniqueIdentifier, id.data)
      .query<{ kind: string }>('SELECT kind FROM dbo.fc_limousine_options WHERE id = @id');
    if (!existing.recordset[0]) return NextResponse.json({ success: false, error: 'Option not found' }, { status: 404 });
    if (existing.recordset[0].kind === 'VEHICLE_TYPE') {
      await requireModuleAction(request, 'limousine', 'rates', { legacyRoles: LIMOUSINE_WRITE_ROLES });
    }

    const result = await pool.request()
      .input('id', sql.UniqueIdentifier, id.data)
      .query<{ kind: string; name: string; rates_cleared: number }>(`
        SET XACT_ABORT ON;
        BEGIN TRANSACTION;
        DECLARE @gone TABLE (kind NVARCHAR(20), name NVARCHAR(200));
        DELETE FROM dbo.fc_limousine_options OUTPUT DELETED.kind, DELETED.name INTO @gone WHERE id = @id;
        DECLARE @rates INT = 0;
        IF EXISTS (SELECT 1 FROM @gone WHERE kind = 'VEHICLE_TYPE') AND OBJECT_ID('dbo.fc_limousine_rates', 'U') IS NOT NULL
        BEGIN
          DELETE r FROM dbo.fc_limousine_rates r JOIN @gone g ON r.vehicle_type = g.name;
          SET @rates = @@ROWCOUNT;
        END
        -- …and its Peak Event rates row.
        IF EXISTS (SELECT 1 FROM @gone WHERE kind = 'VEHICLE_TYPE') AND OBJECT_ID('dbo.fc_limousine_peak_rates', 'U') IS NOT NULL
        BEGIN
          DELETE r FROM dbo.fc_limousine_peak_rates r JOIN @gone g ON r.vehicle_type = g.name;
          SET @rates = @rates + @@ROWCOUNT;
        END
        COMMIT TRANSACTION;
        SELECT kind, name, @rates AS rates_cleared FROM @gone;
      `);
    const row = result.recordset[0];
    if (!row) return NextResponse.json({ success: false, error: 'Option not found' }, { status: 404 });

    logActionAudit(user, {
      action: 'DELETE', module: 'limousine', recordTable: 'fc_limousine_options', recordId: id.data,
      summary: `Removed ${row.kind.toLowerCase()} "${row.name}" from the limousine dropdown${row.rates_cleared ? ' and cleared its rates' : ''}`,
    }).catch((e) => console.error('[limousine options DELETE] audit failed:', e));

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    if (isMissingTable(error)) return NextResponse.json({ success: false, error: MISSING_TABLE_ERROR }, { status: 503 });
    console.error('[limousine options DELETE]', error);
    return NextResponse.json({ success: false, error: 'Failed to delete option' }, { status: 500 });
  }
}
