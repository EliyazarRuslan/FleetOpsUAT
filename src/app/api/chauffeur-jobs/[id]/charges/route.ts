import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { getPool, getReadPool, sql } from '@/lib/db';
import { requireModuleAction } from '@/server/accessControl';
import { logActionAudit } from '@/server/audit';
import { isMissingTable } from '@/server/limousineOptions';
import {
  cancellationCents, CHARGE_AMOUNT_RE, CHARGE_DESCRIPTION_MAX, CHARGE_TYPES, formatSgd, MAX_CHARGE_LINES, totalCents,
} from '@/lib/limousineCharges';
import { CHAUFFEUR_WRITE_ROLES, MISSING_CHAUFFEUR_TABLES } from '@/server/chauffeurJobs';

// Chauffeur job charges — the same contract as /api/bookings/[id]/charges,
// on fc_chauffeur_job_charges (+ fc_chauffeur_jobs.cancellation_percent).
const idSchema = z.string().uuid();

const lineSchema = z.object({
  chargeType: z.enum(CHARGE_TYPES),
  description: z.string().transform((v) => v.replace(/\r\n?/g, '\n').trim())
    .refine((v) => v.length <= CHARGE_DESCRIPTION_MAX, `Description must be ${CHARGE_DESCRIPTION_MAX} characters or fewer`).default(''),
  amount: z.string().trim().regex(CHARGE_AMOUNT_RE, 'Amounts must be SGD with up to 2 decimals (e.g. 80 or 12.50)'),
}).refine((l) => l.chargeType !== 'OTHER' || l.description.length > 0, { message: '"Other" charges need a description' });

const putSchema = z.object({
  lines: z.array(lineSchema).max(MAX_CHARGE_LINES, `At most ${MAX_CHARGE_LINES} charge lines`),
  cancellation: z.union([z.literal(0), z.literal(50), z.literal(100)]).nullable().optional(),
});

/** GET — the job's charge lines (in order) and its cancellation %. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    const { id } = await params;
    if (!idSchema.safeParse(id).success) return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
    const pool = await getReadPool();
    const result = await pool.request().input('id', sql.UniqueIdentifier, id).query<{ charge_type: string; description: string | null; amount: number }>(
      'SELECT charge_type, description, amount FROM dbo.fc_chauffeur_job_charges WHERE job_id = @id ORDER BY line_no',
    );
    const job = await pool.request().input('id', sql.UniqueIdentifier, id).query<{ cancellation_percent: number | null }>(
      'SELECT cancellation_percent FROM dbo.fc_chauffeur_jobs WHERE id = @id',
    );
    if (!job.recordset[0]) return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
    const lines = result.recordset.map((r) => ({ chargeType: r.charge_type, description: r.description ?? '', amount: Number(r.amount).toFixed(2) }));
    return NextResponse.json({ success: true, data: { lines, cancellation: job.recordset[0].cancellation_percent } });
  } catch (error) {
    if (isMissingTable(error)) return NextResponse.json({ success: false, error: MISSING_CHAUFFEUR_TABLES }, { status: 503 });
    console.error('[chauffeur-job charges GET]', error);
    return NextResponse.json({ success: false, error: 'Failed to load charges' }, { status: 500 });
  }
}

/** PUT { lines, cancellation } — replace the job's charge lines (all-or-nothing). */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireModuleAction(request, 'bookings', 'charges', { legacyRoles: CHAUFFEUR_WRITE_ROLES });
    const { id } = await params;
    if (!idSchema.safeParse(id).success) return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
    const parsed = putSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message || 'Invalid charges' }, { status: 400 });
    const { lines, cancellation } = parsed.data;

    const pool = await getPool();
    const job = await pool.request().input('id', sql.UniqueIdentifier, id).query<{ job_code: string }>('SELECT job_code FROM dbo.fc_chauffeur_jobs WHERE id = @id');
    if (!job.recordset[0]) return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });

    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      await new sql.Request(tx).input('id', sql.UniqueIdentifier, id).query('DELETE FROM dbo.fc_chauffeur_job_charges WHERE job_id = @id');
      for (const [index, line] of lines.entries()) {
        await new sql.Request(tx)
          .input('job_id', sql.UniqueIdentifier, id)
          .input('line_no', sql.Int, index + 1)
          .input('charge_type', sql.NVarChar(30), line.chargeType)
          .input('description', sql.NVarChar(CHARGE_DESCRIPTION_MAX), line.description || null)
          .input('amount', sql.Decimal(12, 2), Number(line.amount))
          .input('created_by', sql.Int, user.userId)
          .query(`
            INSERT INTO dbo.fc_chauffeur_job_charges (job_id, line_no, charge_type, description, amount, created_by)
            VALUES (@job_id, @line_no, @charge_type, @description, @amount, @created_by)
          `);
      }
      if (cancellation !== undefined) {
        await new sql.Request(tx).input('id', sql.UniqueIdentifier, id).input('percent', sql.Int, cancellation)
          .query('UPDATE dbo.fc_chauffeur_jobs SET cancellation_percent = @percent WHERE id = @id');
      }
      await tx.commit();
    } catch (error) {
      await tx.rollback().catch((e) => console.error('[chauffeur-job charges PUT] rollback failed:', e));
      throw error;
    }

    const total = totalCents(lines);
    logActionAudit(user, {
      action: 'UPDATE', module: 'limousine', recordTable: 'fc_chauffeur_job_charges', recordId: id,
      summary: `Set ${lines.length} charge line(s) on chauffeur job #${job.recordset[0].job_code} — total ${formatSgd(total)}`
        + (cancellation !== undefined && cancellation !== null ? ` — job cancelled, ${cancellation}% charged (${formatSgd(cancellationCents(total, cancellation))})` : ''),
    }).catch((e) => console.error('[chauffeur-job charges PUT] audit failed:', e));

    return NextResponse.json({ success: true, data: { lines, cancellation: cancellation ?? null } });
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    if (isMissingTable(error)) return NextResponse.json({ success: false, error: MISSING_CHAUFFEUR_TABLES }, { status: 503 });
    console.error('[chauffeur-job charges PUT]', error);
    return NextResponse.json({ success: false, error: 'Failed to save charges' }, { status: 500 });
  }
}
