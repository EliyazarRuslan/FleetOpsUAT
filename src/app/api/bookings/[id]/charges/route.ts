import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { getPool, getReadPool, sql } from '@/lib/db';
import { logActionAudit } from '@/server/audit';
import { jobCodeOf, tripLinesOf } from '@/lib/limousineTrip';
import {
  cancellationCents, CHARGE_AMOUNT_RE, CHARGE_DESCRIPTION_MAX, CHARGE_TYPES, formatSgd, MAX_CHARGE_LINES, totalCents,
} from '@/lib/limousineCharges';
import { isMissingTable } from '@/server/limousineOptions';
import { jobMasterCredit, setMasterCreditRefund } from '@/server/limousineMasterCredits';

/** Pre-v2 allowlist for booking writes (was login-only). */
const BOOKING_ROLES = ['super_admin', 'branch_manager', 'cce', 'customer_service'] as const;
const MISSING_CHARGES_TABLE = 'Charges are not set up yet — run scripts/add-limousine-job-charges-table.ts';

const idSchema = z.string().uuid();

const lineSchema = z.object({
  chargeType: z.enum(CHARGE_TYPES),
  // Multi-line allowed (e.g. one chauffeur time span per line); CRLF → LF.
  description: z.string().transform((v) => v.replace(/\r\n?/g, '\n').trim())
    .refine((v) => v.length <= CHARGE_DESCRIPTION_MAX, `Description must be ${CHARGE_DESCRIPTION_MAX} characters or fewer`).default(''),
  amount: z.string().trim().regex(CHARGE_AMOUNT_RE, 'Amounts must be SGD with up to 2 decimals (e.g. 80 or 12.50)'),
}).refine((l) => l.chargeType !== 'OTHER' || l.description.length > 0, { message: '"Other" charges need a description' });

const putSchema = z.object({
  lines: z.array(lineSchema).max(MAX_CHARGE_LINES, `At most ${MAX_CHARGE_LINES} charge lines`),
  // Job cancellation: the % of the charges still billed (0 / 50 / 100); null =
  // not cancelled; omitted = leave as is.
  cancellation: z.union([z.literal(0), z.literal(50), z.literal(100)]).nullable().optional(),
  // A cancelled job that claimed a Limousine credit: give the credit back (true) or
  // count it as used (false). Ignored unless the job is cancelled.
  refundCredit: z.boolean().optional(),
});

const MISSING_CANCELLATIONS_TABLE = 'Job cancellation is not set up yet — run scripts/add-limousine-job-cancellations-table.ts';

interface ChargeRow { charge_type: string; description: string | null; amount: number; created_at: Date }

/** GET — the job's charge lines, in order. */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    const { id } = await params;
    if (!idSchema.safeParse(id).success) return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });

    const pool = await getReadPool();
    const result = await pool.request()
      .input('id', sql.UniqueIdentifier, id)
      .query<ChargeRow>('SELECT charge_type, description, amount, created_at FROM dbo.fc_limousine_job_charges WHERE booking_id = @id ORDER BY line_no');
    const lines = result.recordset.map((r) => ({ chargeType: r.charge_type, description: r.description ?? '', amount: Number(r.amount).toFixed(2) }));
    // Cancellation % (null = not cancelled, or the table isn't set up yet).
    let cancellation: number | null = null;
    try {
      const c = await pool.request().input('id', sql.UniqueIdentifier, id)
        .query<{ charge_percent: number }>('SELECT charge_percent FROM dbo.fc_limousine_job_cancellations WHERE booking_id = @id');
      cancellation = c.recordset[0]?.charge_percent ?? null;
    } catch (error) {
      if (!isMissingTable(error)) throw error;
    }
    // A Transfer that claimed a Limousine credit is priced with its base fare waived
    // (unless the job was cancelled and the credit refunded).
    const credit = await jobMasterCredit(pool, id);
    return NextResponse.json({ success: true, data: { lines, cancellation, credit, savedAt: result.recordset[0]?.created_at ?? null } });
  } catch (error) {
    if (isMissingTable(error)) return NextResponse.json({ success: false, error: MISSING_CHARGES_TABLE }, { status: 503 });
    console.error('[booking charges GET] failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to load charges' }, { status: 500 });
  }
}

/** PUT { lines } — replaces the job's charge lines (all-or-nothing). Allowed in
 *  any status: charges are often finalised after the ride has completed. */
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireModuleAction(request, 'bookings', 'charges', { legacyRoles: [...BOOKING_ROLES] });
    const { id } = await params;
    if (!idSchema.safeParse(id).success) return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });

    const parsed = putSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message || 'Invalid charges' }, { status: 400 });
    const { lines, cancellation, refundCredit } = parsed.data;

    const pool = await getPool();
    const job = await pool.request()
      .input('id', sql.UniqueIdentifier, id)
      .query<{ notes: string | null }>('SELECT notes FROM bookings WHERE id = @id');
    const row = job.recordset[0];
    if (!row) return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
    if (!tripLinesOf(row.notes).length) return NextResponse.json({ success: false, error: 'Charges apply to limousine jobs only' }, { status: 400 });

    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      await new sql.Request(tx).input('id', sql.UniqueIdentifier, id).query('DELETE FROM dbo.fc_limousine_job_charges WHERE booking_id = @id');
      for (const [index, line] of lines.entries()) {
        await new sql.Request(tx)
          .input('booking_id', sql.UniqueIdentifier, id)
          .input('line_no', sql.Int, index + 1)
          .input('charge_type', sql.NVarChar(30), line.chargeType)
          .input('description', sql.NVarChar(CHARGE_DESCRIPTION_MAX), line.description || null)
          .input('amount', sql.Decimal(12, 2), Number(line.amount))
          .input('created_by', sql.Int, user.userId)
          .query(`
            INSERT INTO dbo.fc_limousine_job_charges (booking_id, line_no, charge_type, description, amount, created_by)
            VALUES (@booking_id, @line_no, @charge_type, @description, @amount, @created_by)
          `);
      }
      if (cancellation !== undefined) {
        const req = new sql.Request(tx).input('id', sql.UniqueIdentifier, id).input('updated_by', sql.Int, user.userId);
        if (cancellation === null) {
          // Not cancelled — tolerate the table not existing yet.
          await req.query(`IF OBJECT_ID('dbo.fc_limousine_job_cancellations', 'U') IS NOT NULL DELETE FROM dbo.fc_limousine_job_cancellations WHERE booking_id = @id`);
        } else {
          await req.input('percent', sql.Int, cancellation).query(`
            MERGE dbo.fc_limousine_job_cancellations WITH (HOLDLOCK) AS t
            USING (SELECT @id AS booking_id) AS s ON t.booking_id = s.booking_id
            WHEN MATCHED THEN UPDATE SET charge_percent = @percent, updated_by = @updated_by, updated_at = GETDATE()
            WHEN NOT MATCHED THEN INSERT (booking_id, charge_percent, updated_by) VALUES (@id, @percent, @updated_by);
          `).catch((error) => {
            throw isMissingTable(error) ? Object.assign(new Error(MISSING_CANCELLATIONS_TABLE), { cancellationsMissing: true }) : error;
          });
        }
        // No longer cancelled → the job keeps its credit; cancelled → as chosen.
        const refundError = cancellation === null
          ? await setMasterCreditRefund(tx, id, false)
          : refundCredit !== undefined ? await setMasterCreditRefund(tx, id, refundCredit) : null;
        if (refundError) {
          await tx.rollback();
          return NextResponse.json({ success: false, error: refundError }, { status: 409 });
        }
      }
      await tx.commit();
    } catch (error) {
      await tx.rollback().catch((e) => console.error('[booking charges PUT] rollback failed:', e));
      if ((error as { cancellationsMissing?: boolean }).cancellationsMissing) {
        return NextResponse.json({ success: false, error: MISSING_CANCELLATIONS_TABLE }, { status: 503 });
      }
      throw error;
    }

    const code = jobCodeOf(row.notes);
    logActionAudit(user, {
      action: 'UPDATE', module: 'bookings', recordTable: 'fc_limousine_job_charges', recordId: String(id),
      summary: `Set ${lines.length} charge line(s) on limousine job ${code ? `#${code}` : id} — total ${formatSgd(totalCents(lines))}`
        + (cancellation !== undefined && cancellation !== null ? ` — job cancelled, ${cancellation}% charged (${formatSgd(cancellationCents(totalCents(lines), cancellation))})` : '')
        + (cancellation !== undefined && cancellation !== null && refundCredit !== undefined ? ` — Limousine credit ${refundCredit ? 'refunded' : 'used'}` : ''),
    }).catch((e) => console.error('[booking charges PUT] audit failed:', e));

    return NextResponse.json({ success: true, data: { lines, cancellation: cancellation ?? null } });
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    if (isMissingTable(error)) return NextResponse.json({ success: false, error: MISSING_CHARGES_TABLE }, { status: 503 });
    console.error('[booking charges PUT] failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to save charges' }, { status: 500 });
  }
}
