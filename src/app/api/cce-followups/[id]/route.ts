import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getPool, getReadPool, sql } from '@/lib/db';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { CCE_ROLES, isElevated, isOwnRecordsOnly } from '../access';
import { logPatchAudit } from '@/server/audit';

const REASON_VALUES = ['RETURN_VEHICLE', 'CLAIM_BILL', 'VOUCHER_SEND', 'QUOTE_CHASE', 'GENERAL'] as const;

const CF_AUDIT_FIELDS: Record<string, string> = {
  dueAt: 'Due At', notes: 'Notes', reason: 'Reason',
};

const patchSchema = z.object({
  dueAt: z.iso.datetime().optional(),
  notes: z.string().max(1000).nullable().optional(),
  reason: z.enum(REASON_VALUES).optional(),
}).refine(
  (v) => v.dueAt !== undefined || v.notes !== undefined || v.reason !== undefined,
  { message: 'At least one of dueAt, notes, or reason is required' },
);

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireModuleView(request, 'cce-followups', { legacyRoles: CCE_ROLES });

    const { id } = await params;
    const pool = await getReadPool();
    const result = await pool.request()
      .input('id', sql.NVarChar(100), id)
      .query(`
        SELECT f.*, u.full_name AS cce_full_name
        FROM fc_cce_followups f
        LEFT JOIN users u ON u.id = f.cce_user_id
        WHERE f.id = @id
      `);

    if (result.recordset.length === 0) {
      return NextResponse.json({ success: false, error: 'Follow-up not found' }, { status: 404 });
    }

    const row = result.recordset[0];
    if (isOwnRecordsOnly(user) && row.cce_user_id !== user.userId) {
      return NextResponse.json({ success: false, error: 'Insufficient permissions' }, { status: 403 });
    }

    return NextResponse.json({ success: true, data: row });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('GET /api/cce-followups/[id] error:', error);
    return NextResponse.json({ success: false, error: 'Failed to load follow-up' }, { status: 500 });
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireModuleView(request, 'cce-followups', { legacyRoles: CCE_ROLES });

    const body = await request.json().catch(() => null);
    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    const { id } = await params;
    const pool = await getPool();

    const lookup = await pool.request()
      .input('id', sql.NVarChar(100), id)
      .query('SELECT id, cce_user_id, status FROM fc_cce_followups WHERE id = @id');

    if (lookup.recordset.length === 0) {
      return NextResponse.json({ success: false, error: 'Follow-up not found' }, { status: 404 });
    }

    const current = lookup.recordset[0] as { id: string; cce_user_id: number; status: string };
    const isOwner = current.cce_user_id === user.userId;
    if (!isOwner && !isElevated(user)) {
      return NextResponse.json({ success: false, error: 'Insufficient permissions' }, { status: 403 });
    }

    if (current.status !== 'OPEN') {
      return NextResponse.json(
        { success: false, error: `Cannot edit follow-up in ${current.status} state` },
        { status: 400 },
      );
    }

    const sets: string[] = [];
    const req = pool.request().input('id', sql.NVarChar(100), id);
    if (parsed.data.dueAt !== undefined) {
      sets.push('due_at = @due_at');
      req.input('due_at', sql.DateTime2, parsed.data.dueAt);
    }
    if (parsed.data.notes !== undefined) {
      sets.push('notes = @notes');
      req.input('notes', sql.NVarChar(1000), parsed.data.notes);
    }
    if (parsed.data.reason !== undefined) {
      sets.push('reason = @reason');
      req.input('reason', sql.NVarChar(64), parsed.data.reason);
    }
    sets.push('updated_at = GETDATE()');

    const result = await req.query(`
      UPDATE fc_cce_followups
      SET ${sets.join(', ')}
      OUTPUT INSERTED.*
      WHERE id = @id AND status = 'OPEN'
    `);

    if (result.recordset.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Follow-up state changed before update; refresh and retry' },
        { status: 409 },
      );
    }

    const auditFields: Record<string, string> = {};
    if (parsed.data.dueAt !== undefined) auditFields.dueAt = parsed.data.dueAt;
    if (parsed.data.notes !== undefined) auditFields.notes = parsed.data.notes ?? '';
    if (parsed.data.reason !== undefined) auditFields.reason = parsed.data.reason;
    logPatchAudit(user, 'cce-followups', 'fc_cce_followups', id, auditFields, CF_AUDIT_FIELDS)
      .catch((e) => console.error('[cce-followups PATCH] audit failed:', e));

    return NextResponse.json({ success: true, data: result.recordset[0] });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('PATCH /api/cce-followups/[id] error:', error);
    return NextResponse.json({ success: false, error: 'Failed to update follow-up' }, { status: 500 });
  }
}
