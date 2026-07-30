import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { getPool, sql } from '@/lib/db';
import { logActionAudit } from '@/server/audit';

const CCE_SIDE_ROLES = ['cce', 'customer_service', 'super_admin', 'branch_manager'] as const;

const CLASSIFICATIONS = ['RECOVERY', 'NON_RECOVERY', 'OPEN_RENTAL', 'SELF_COLLECT'] as const;
const URGENCIES = ['URGENT', 'NON_URGENT', 'APPOINTMENT'] as const;

const classifySchema = z.object({
  classification: z.enum(CLASSIFICATIONS),
  urgency: z.enum(URGENCIES).optional(),
});

function resolveUrgency(
  classification: (typeof CLASSIFICATIONS)[number],
  supplied: (typeof URGENCIES)[number] | undefined,
): { ok: true; urgency: (typeof URGENCIES)[number] } | { ok: false; error: string } {
  // APPOINTMENT is a NON_RECOVERY-only sub-type (Non-Urgent / Urgent / Appointment).
  if (supplied === 'APPOINTMENT' && classification !== 'NON_RECOVERY') {
    return { ok: false, error: 'APPOINTMENT urgency is only valid for NON_RECOVERY' };
  }
  switch (classification) {
    case 'RECOVERY':
      return { ok: true, urgency: supplied ?? 'URGENT' };
    case 'NON_RECOVERY':
      if (!supplied) return { ok: false, error: 'urgency is required for NON_RECOVERY' };
      return { ok: true, urgency: supplied };
    case 'OPEN_RENTAL':
      return { ok: true, urgency: 'URGENT' };
    case 'SELF_COLLECT':
      return { ok: true, urgency: 'NON_URGENT' };
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireModuleAction(request, 'call-intakes', 'classify', { legacyRoles: [...CCE_SIDE_ROLES] });
    const { id } = await params;

    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });

    const parsed = classifySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    const resolved = resolveUrgency(parsed.data.classification, parsed.data.urgency);
    if (!resolved.ok) {
      return NextResponse.json({ success: false, error: resolved.error }, { status: 400 });
    }

    const pool = await getPool();
    const existingRes = await pool.request()
      .input('id', sql.NVarChar(100), id)
      .query(`SELECT id, status FROM fc_call_intakes WHERE id = @id`);
    const existing = existingRes.recordset[0];
    if (!existing) {
      return NextResponse.json({ success: false, error: 'Call intake not found' }, { status: 404 });
    }
    if (existing.status !== 'OPEN') {
      return NextResponse.json({ success: false, error: 'Cannot classify a non-OPEN intake' }, { status: 400 });
    }

    const result = await pool.request()
      .input('id', sql.NVarChar(100), id)
      .input('classification', sql.NVarChar(32), parsed.data.classification)
      .input('urgency', sql.NVarChar(32), resolved.urgency)
      .query(`
        UPDATE fc_call_intakes
        SET classification = @classification,
            urgency        = @urgency,
            updated_at     = GETDATE()
        OUTPUT INSERTED.*
        WHERE id = @id
      `);

    logActionAudit(user, {
      action: 'UPDATE', module: 'call-intakes', recordTable: 'fc_call_intakes', recordId: id,
      fieldName: 'classification', newValue: parsed.data.classification,
      summary: `Classified as ${parsed.data.classification} / ${resolved.urgency}`,
    }).catch((e) => console.error('[call-intakes classify] audit failed:', e));

    return NextResponse.json({ success: true, data: result.recordset[0] });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[call-intakes] classify error', error);
    return NextResponse.json({ success: false, error: 'Failed to classify call intake' }, { status: 500 });
  }
}
