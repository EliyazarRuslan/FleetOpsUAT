import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleCreate } from '@/server/accessControl';
import { getPool, sql } from '@/lib/db';
import { logActionAudit } from '@/server/audit';
import { jobCodeOf, limousineJobIdDatePrefix, nextLimousineJobId, tripLinesOf, withoutMileageLines } from '@/lib/limousineTrip';
import { MAX_REPEAT_DATES, repeatEndDate, withJobCode } from '@/lib/limousineRepeat';
import { CHARGE_AMOUNT_RE, CHARGE_DESCRIPTION_MAX, CHARGE_TYPES, MAX_CHARGE_LINES } from '@/lib/limousineCharges';

/** Pre-v2 allowlist for booking writes (as POST /api/bookings). */
const BOOKING_ROLES = ['super_admin', 'branch_manager', 'cce', 'customer_service'] as const;

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Dates must be YYYY-MM-DD')
  .refine((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d), 'Invalid date');

/** As PUT /api/bookings/[id]/charges. */
const chargeLineSchema = z.object({
  chargeType: z.enum(CHARGE_TYPES),
  description: z.string().transform((v) => v.replace(/\r\n?/g, '\n').trim())
    .refine((v) => v.length <= CHARGE_DESCRIPTION_MAX, `Description must be ${CHARGE_DESCRIPTION_MAX} characters or fewer`).default(''),
  amount: z.string().trim().regex(CHARGE_AMOUNT_RE, 'Amounts must be SGD with up to 2 decimals (e.g. 80 or 12.50)'),
}).refine((l) => l.chargeType !== 'OTHER' || l.description.length > 0, { message: '"Other" charges need a description' });

const bodySchema = z.object({
  dates: z.array(dateSchema)
    .min(1, 'Pick at least one date')
    .max(MAX_REPEAT_DATES, `At most ${MAX_REPEAT_DATES} dates at a time`),
  // Re-priced charges for copies that fall in a different Master contract period
  // (the Repeat tab prices them); other copies take the source's charges exactly.
  charges: z.record(dateSchema, z.array(chargeLineSchema).max(MAX_CHARGE_LINES, `At most ${MAX_CHARGE_LINES} charge lines`)).optional(),
}).refine((b) => {
  const picked = new Set(b.dates);
  return Object.keys(b.charges ?? {}).every((d) => picked.has(d));
}, { message: 'Re-priced charges must be for a picked date' });

interface SourceRow {
  assetnum: string; customer_name: string; customer_code: string; start_date: string; end_date: string;
  daily_rate: number | null; total_amount: number | null; notes: string | null;
}

/** POST { dates, charges? } — copies a limousine job onto each date: identical
 *  details and subcon cost, the same charges (or the re-priced ones sent for a
 *  date in another Master contract period), a new Job ID each (issued as a new job's, from today's date). All copies are created together or not at all. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireModuleCreate(request, 'bookings', { legacyRoles: [...BOOKING_ROLES] });
    const { id } = await params;
    if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message || 'Invalid dates' }, { status: 400 });
    const dates = [...new Set(parsed.data.dates)].sort();
    const repriced = parsed.data.charges ?? {};

    const pool = await getPool();
    const tx = new sql.Transaction(pool);
    await tx.begin();
    let created: { id: string; jobCode: string; date: string; repriced: boolean }[] = [];
    let sourceCode: string | null = null;
    try {
      // Same lock as New Job — no two creates issue the same Job ID.
      await new sql.Request(tx).query(`
        DECLARE @lock INT;
        EXEC @lock = sp_getapplock @Resource = 'limousine-job-code', @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 10000;
        IF @lock < 0 THROW 50001, 'Could not reserve a job code — try again', 1;
      `);
      const source = (await new sql.Request(tx).input('id', sql.UniqueIdentifier, id).query<SourceRow>(`
        SELECT assetnum, customer_name, customer_code,
               CONVERT(varchar(10), start_date, 23) AS start_date, CONVERT(varchar(10), end_date, 23) AS end_date,
               daily_rate, total_amount, notes
        FROM bookings WHERE id = @id
      `)).recordset[0];
      if (!source) { await tx.rollback(); return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 }); }
      if (!tripLinesOf(source.notes).length) {
        await tx.rollback();
        return NextResponse.json({ success: false, error: 'Only limousine jobs can be repeated' }, { status: 400 });
      }
      sourceCode = jobCodeOf(source.notes);

      const issued = (await new sql.Request(tx).query<{ notes: string | null }>(`SELECT notes FROM bookings WHERE notes LIKE N'%Job code: ______%'`))
        .recordset.flatMap((r) => jobCodeOf(r.notes) ?? []);
      const datePrefix = limousineJobIdDatePrefix(new Date());

      for (const date of dates) {
        const jobCode = nextLimousineJobId(datePrefix, issued);
        issued.push(jobCode);
        const inserted = await new sql.Request(tx)
          .input('assetnum', sql.VarChar(50), source.assetnum)
          .input('customer_name', sql.VarChar(200), source.customer_name)
          .input('customer_code', sql.VarChar(50), source.customer_code)
          .input('start_date', sql.Date, new Date(date))
          .input('end_date', sql.Date, new Date(repeatEndDate(source.start_date, source.end_date, date)))
          .input('daily_rate', sql.Decimal(10, 2), source.daily_rate)
          .input('total_amount', sql.Decimal(10, 2), source.total_amount)
          .input('notes', sql.NVarChar, withJobCode(withoutMileageLines(source.notes), jobCode))
          .input('created_by', sql.Int, user.userId)
          .query<{ id: string }>(`
            INSERT INTO bookings (id, assetnum, customer_name, customer_code, start_date, end_date,
                                  status, daily_rate, total_amount, notes, created_at, created_by)
            OUTPUT INSERTED.id
            VALUES (NEWID(), @assetnum, @customer_name, @customer_code, @start_date, @end_date,
                    'PENDING', @daily_rate, @total_amount, @notes, GETDATE(), @created_by)
          `);
        const newId = String(inserted.recordset[0]?.id);
        // Charges: re-priced for a copy that changes Master contract period (its
        // custom lines carried forward), else copied exactly, line for line. The
        // subcon cost is always copied exactly. Each copy is then checked / edited
        // on its own in Edit Charges. Skipped where a table isn't set up yet.
        const lines = repriced[date];
        for (const [index, line] of (lines ?? []).entries()) {
          await new sql.Request(tx)
            .input('booking_id', sql.UniqueIdentifier, newId)
            .input('line_no', sql.Int, index + 1)
            .input('charge_type', sql.NVarChar(30), line.chargeType)
            .input('description', sql.NVarChar(CHARGE_DESCRIPTION_MAX), line.description || null)
            .input('amount', sql.Decimal(12, 2), Number(line.amount))
            .input('created_by', sql.Int, user.userId)
            .query(`
              IF OBJECT_ID('dbo.fc_limousine_job_charges', 'U') IS NOT NULL
                INSERT INTO dbo.fc_limousine_job_charges (booking_id, line_no, charge_type, description, amount, created_by)
                VALUES (@booking_id, @line_no, @charge_type, @description, @amount, @created_by)
            `);
        }
        await new sql.Request(tx)
          .input('source', sql.UniqueIdentifier, id)
          .input('target', sql.UniqueIdentifier, newId)
          .input('created_by', sql.Int, user.userId)
          .query(`
            ${lines ? '' : `IF OBJECT_ID('dbo.fc_limousine_job_charges', 'U') IS NOT NULL
              INSERT INTO dbo.fc_limousine_job_charges (booking_id, line_no, charge_type, description, amount, created_by)
              SELECT @target, line_no, charge_type, description, amount, @created_by
              FROM dbo.fc_limousine_job_charges WHERE booking_id = @source;`}
            IF OBJECT_ID('dbo.fc_limousine_job_subcon_costs', 'U') IS NOT NULL
              INSERT INTO dbo.fc_limousine_job_subcon_costs (booking_id, line_no, subcon_id, subcon_name, charge_type, description, amount, created_by)
              SELECT @target, line_no, subcon_id, subcon_name, charge_type, description, amount, @created_by
              FROM dbo.fc_limousine_job_subcon_costs WHERE booking_id = @source;
          `);
        created = [...created, { id: newId, jobCode, date, repriced: Boolean(lines) }];
      }
      await tx.commit();
    } catch (error) {
      await tx.rollback().catch((e) => console.error('[bookings repeat] rollback failed:', e));
      throw error;
    }

    logActionAudit(user, {
      action: 'CREATE', module: 'bookings', recordTable: 'bookings', recordId: id,
      summary: `Repeated limousine job ${sourceCode ? `#${sourceCode}` : id} on ${dates.length} date${dates.length === 1 ? '' : 's'} — ${created.map((c) => `#${c.jobCode}${c.repriced ? ' (re-priced for its Master contract period)' : ''}`).join(', ')}`,
    }).catch((e) => console.error('[bookings repeat] audit failed:', e));

    return NextResponse.json({ success: true, data: created }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    if (error instanceof Error && error.message === 'Daily limousine job ID limit reached (999)') {
      return NextResponse.json({ success: false, error: 'Daily Job ID limit reached (999) — try fewer dates' }, { status: 409 });
    }
    console.error('[bookings repeat] failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to repeat job' }, { status: 500 });
  }
}
