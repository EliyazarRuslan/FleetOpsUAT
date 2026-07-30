import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getPool, sql } from '@/lib/db';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { CCE_ROLES, isElevated } from '../../access';
import { logActionAudit } from '@/server/audit';

const cancelSchema = z.object({
  reason: z.string().trim().min(1).max(500).optional(),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireModuleAction(request, 'cce-followups', 'cancel', { legacyRoles: CCE_ROLES });

    const body = await request.json().catch(() => ({}));
    const parsed = cancelSchema.safeParse(body ?? {});
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    const { id } = await params;
    const pool = await getPool();

    const lookup = await pool.request()
      .input('id', sql.NVarChar(100), id)
      .query('SELECT id, cce_user_id, status, notes FROM fc_cce_followups WHERE id = @id');

    if (lookup.recordset.length === 0) {
      return NextResponse.json({ success: false, error: 'Follow-up not found' }, { status: 404 });
    }

    const current = lookup.recordset[0] as {
      id: string; cce_user_id: number; status: string; notes: string | null;
    };
    const isOwner = current.cce_user_id === user.userId;
    if (!isOwner && !isElevated(user)) {
      return NextResponse.json({ success: false, error: 'Insufficient permissions' }, { status: 403 });
    }

    if (current.status !== 'OPEN') {
      return NextResponse.json(
        { success: false, error: `Cannot cancel — follow-up is ${current.status}` },
        { status: 400 },
      );
    }

    let newNotes: string | null = current.notes;
    if (parsed.data.reason) {
      const prefix = `Cancelled: ${parsed.data.reason}`;
      newNotes = current.notes ? `${prefix}\n${current.notes}` : prefix;
      if (newNotes.length > 1000) newNotes = newNotes.slice(0, 1000);
    }

    const result = await pool.request()
      .input('id', sql.NVarChar(100), id)
      .input('notes', sql.NVarChar(1000), newNotes)
      .query(`
        UPDATE fc_cce_followups
        SET status = 'CANCELLED', closed_at = GETDATE(), notes = @notes, updated_at = GETDATE()
        OUTPUT INSERTED.*
        WHERE id = @id AND status = 'OPEN'
      `);

    if (result.recordset.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Follow-up state changed before update; refresh and retry' },
        { status: 409 },
      );
    }

    logActionAudit(user, {
      action: 'UPDATE', module: 'cce-followups', recordTable: 'fc_cce_followups', recordId: id,
      fieldName: 'status', oldValue: current.status, newValue: 'CANCELLED',
      summary: `Cancelled follow-up${parsed.data.reason ? `: ${parsed.data.reason}` : ''}`,
    }).catch((e) => console.error('[cce-followups cancel] audit failed:', e));

    return NextResponse.json({ success: true, data: result.recordset[0] });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('POST /api/cce-followups/[id]/cancel error:', error);
    return NextResponse.json({ success: false, error: 'Failed to cancel follow-up' }, { status: 500 });
  }
}
