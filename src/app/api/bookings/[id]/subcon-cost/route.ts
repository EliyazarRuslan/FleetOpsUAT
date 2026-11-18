import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError, getUserFromRequest } from '@/lib/auth';
import { getPool, getReadPool, sql } from '@/lib/db';
import { requireModuleAction } from '@/server/accessControl';
import { logActionAudit } from '@/server/audit';
import { isMissingTable } from '@/server/limousineOptions';
import { jobCodeOf, tripLinesOf } from '@/lib/limousineTrip';
import { CHARGE_AMOUNT_RE, CHARGE_DESCRIPTION_MAX, CHARGE_TYPES, formatSgd, MAX_CHARGE_LINES, totalCents } from '@/lib/limousineCharges';
import { SUBCON_NAME_MAX } from '@/lib/limousineSubconRates';

/** Same writers as job charges (/api/bookings/[id]/charges). */
const BOOKING_ROLES = ['super_admin', 'branch_manager', 'cce', 'customer_service'] as const;
const MISSING_TABLE = 'Subcon costs are not set up yet — run scripts/add-limousine-job-subcon-costs-table.ts';
const idSchema = z.string().uuid();

const putSchema = z.object({
  subconId: z.string().uuid().nullable(),
  subconName: z.string().trim().min(1).max(SUBCON_NAME_MAX),
  lines: z.array(z.object({
    chargeType: z.enum(CHARGE_TYPES),
    description: z.string().trim().max(CHARGE_DESCRIPTION_MAX),
    amount: z.string().trim().regex(CHARGE_AMOUNT_RE, 'Amounts must be SGD with up to 2 decimals'),
  })).max(MAX_CHARGE_LINES),
});

type CostRow = { subcon_id: string | null; subcon_name: string; charge_type: string; description: string | null; amount: number };

function fail(error: unknown, action: string) {
  if (error instanceof AuthError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
  if (isMissingTable(error)) return NextResponse.json({ success: false, error: MISSING_TABLE }, { status: 503 });
  console.error(`[booking subcon cost] failed to ${action}:`, error);
  return NextResponse.json({ success: false, error: `Failed to ${action}` }, { status: 500 });
}

/** GET — the job's saved subcon cost (null when none). */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    const { id } = await params;
    if (!idSchema.safeParse(id).success) return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
    const pool = await getReadPool();
    const result = await pool.request().input('id', sql.UniqueIdentifier, id).query<CostRow>(`
      SELECT subcon_id, subcon_name, charge_type, description, amount
      FROM dbo.fc_limousine_job_subcon_costs WHERE booking_id = @id ORDER BY line_no
    `);
    const first = result.recordset[0];
    return NextResponse.json({
      success: true,
      data: first ? {
        subconId: first.subcon_id,
        subconName: first.subcon_name,
        lines: result.recordset.map((r) => ({ chargeType: r.charge_type, description: r.description ?? '', amount: Number(r.amount).toFixed(2) })),
      } : null,
    });
  } catch (error) {
    return fail(error, 'load subcon cost');
  }
}

/** PUT { subconId, subconName, lines } — replaces the job's subcon cost lines. */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireModuleAction(request, 'bookings', 'charges', { legacyRoles: [...BOOKING_ROLES] });
    const { id } = await params;
    if (!idSchema.safeParse(id).success) return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
    const parsed = putSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message || 'Invalid subcon cost' }, { status: 400 });
    const { subconId, subconName, lines } = parsed.data;

    const pool = await getPool();
    const job = await pool.request().input('id', sql.UniqueIdentifier, id).query<{ notes: string | null }>('SELECT notes FROM bookings WHERE id = @id');
    const row = job.recordset[0];
    if (!row) return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
    if (!tripLinesOf(row.notes).length) return NextResponse.json({ success: false, error: 'Subcon costs apply to limousine jobs only' }, { status: 400 });

    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      await new sql.Request(tx).input('id', sql.UniqueIdentifier, id).query('DELETE FROM dbo.fc_limousine_job_subcon_costs WHERE booking_id = @id');
      for (const [index, line] of lines.entries()) {
        await new sql.Request(tx)
          .input('booking_id', sql.UniqueIdentifier, id)
          .input('line_no', sql.Int, index + 1)
          .input('subcon_id', sql.UniqueIdentifier, subconId)
          .input('subcon_name', sql.NVarChar(SUBCON_NAME_MAX), subconName)
          .input('charge_type', sql.NVarChar(30), line.chargeType)
          .input('description', sql.NVarChar(CHARGE_DESCRIPTION_MAX), line.description || null)
          .input('amount', sql.Decimal(12, 2), Number(line.amount))
          .input('created_by', sql.Int, user.userId)
          .query(`
            INSERT INTO dbo.fc_limousine_job_subcon_costs (booking_id, line_no, subcon_id, subcon_name, charge_type, description, amount, created_by)
            VALUES (@booking_id, @line_no, @subcon_id, @subcon_name, @charge_type, @description, @amount, @created_by)
          `);
      }
      await tx.commit();
    } catch (error) {
      await tx.rollback().catch((rollbackError) => console.error('[booking subcon cost PUT] rollback failed:', rollbackError));
      throw error;
    }

    const code = jobCodeOf(row.notes);
    logActionAudit(user, {
      action: 'UPDATE', module: 'bookings', recordTable: 'fc_limousine_job_subcon_costs', recordId: id,
      summary: `Set ${subconName} cost on limousine job ${code ? `#${code}` : id} — ${formatSgd(totalCents(lines))}`,
    }).catch((error) => console.error('[booking subcon cost PUT] audit failed:', error));
    return NextResponse.json({ success: true });
  } catch (error) {
    return fail(error, 'save subcon cost');
  }
}

/** DELETE — clear the job's subcon cost (the job is no longer Farm-Out). */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireModuleAction(request, 'bookings', 'charges', { legacyRoles: [...BOOKING_ROLES] });
    const { id } = await params;
    if (!idSchema.safeParse(id).success) return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
    const pool = await getPool();
    const deleted = await pool.request().input('id', sql.UniqueIdentifier, id)
      .query('DELETE FROM dbo.fc_limousine_job_subcon_costs WHERE booking_id = @id');
    if (deleted.rowsAffected[0]) {
      logActionAudit(user, {
        action: 'DELETE', module: 'bookings', recordTable: 'fc_limousine_job_subcon_costs', recordId: id,
        summary: `Cleared the subcon cost on limousine job ${id}`,
      }).catch((error) => console.error('[booking subcon cost DELETE] audit failed:', error));
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    return fail(error, 'clear subcon cost');
  }
}
