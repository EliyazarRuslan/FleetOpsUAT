import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { getPool, getReadPool, sql } from '@/lib/db';
import { requireModuleAction } from '@/server/accessControl';
import { logActionAudit } from '@/server/audit';
import { isMissingTable } from '@/server/limousineOptions';
import { limousineJobIdDatePrefix } from '@/lib/limousineTrip';
import { CHAUFFEUR_CODE_PREFIX, nextChauffeurJobId } from '@/lib/chauffeurJobs';
import {
  ACCOUNT_NOT_FOUND, bindChauffeurFields, CHAUFFEUR_COLUMNS, CHAUFFEUR_WRITE_ROLES, chauffeurJobSchema, chauffeurSubconName, resolveChauffeurAccount, MISSING_CHAUFFEUR_TABLES, SUBCON_NOT_FOUND, toChauffeurJob, type ChauffeurRow,
} from '@/server/chauffeurJobs';

/** GET — every chauffeur job, newest first (with its cancellation %). */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    const pool = await getReadPool();
    const result = await pool.request().query<ChauffeurRow>(`SELECT ${CHAUFFEUR_COLUMNS} FROM dbo.fc_chauffeur_jobs ORDER BY created_at DESC`);
    return NextResponse.json({ success: true, data: result.recordset.map((r) => ({ ...toChauffeurJob(r), cancellation: r.cancellation_percent })) });
  } catch (error) {
    if (isMissingTable(error)) return NextResponse.json({ success: false, error: MISSING_CHAUFFEUR_TABLES }, { status: 503 });
    console.error('[chauffeur-jobs GET]', error);
    return NextResponse.json({ success: false, error: 'Failed to load chauffeur jobs' }, { status: 500 });
  }
}

/** POST — create a chauffeur job with the day's next code: C + YYMMDD and the day's number in radix 32. */
export async function POST(request: NextRequest) {
  try {
    const user = await requireModuleAction(request, 'limousine', 'create-job', { legacyRoles: CHAUFFEUR_WRITE_ROLES });
    const parsed = chauffeurJobSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message || 'Invalid job' }, { status: 400 });
    const d = parsed.data;

    const pool = await getPool();
    const accountName = await resolveChauffeurAccount(pool, d.accountId);
    if (!accountName) return NextResponse.json({ success: false, error: ACCOUNT_NOT_FOUND }, { status: 400 });
    const subconName = await chauffeurSubconName(pool, d);
    if (subconName === null) return NextResponse.json({ success: false, error: SUBCON_NOT_FOUND }, { status: 400 });
    const datePrefix = limousineJobIdDatePrefix(new Date());
    const tx = new sql.Transaction(pool);
    await tx.begin();
    let row: ChauffeurRow;
    try {
      // The app lock serialises concurrent creates so no two get the same code.
      await new sql.Request(tx).query(`
        DECLARE @lock INT;
        EXEC @lock = sp_getapplock @Resource = 'chauffeur-job-code', @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 10000;
        IF @lock < 0 THROW 50001, 'Could not reserve a job code — try again', 1;
      `);
      // C + six characters: the day isn't readable in SQL, so read them all and let the helper pick today's.
      const issued = await new sql.Request(tx).input('like', sql.NVarChar(20), `${CHAUFFEUR_CODE_PREFIX}______`)
        .query<{ job_code: string }>('SELECT job_code FROM dbo.fc_chauffeur_jobs WHERE job_code LIKE @like');
      const jobCode = nextChauffeurJobId(datePrefix, issued.recordset.map((r) => r.job_code));
      const inserted = await bindChauffeurFields(new sql.Request(tx), d, accountName, subconName)
        .input('job_code', sql.NVarChar(12), jobCode)
        .input('created_by', sql.Int, user.userId)
        .query<ChauffeurRow>(`
          INSERT INTO dbo.fc_chauffeur_jobs (job_code, account_id, account_name, customer_name, customer_phone,
            job_date, start_time, end_time, job_type, driver_name, subcon_id, subcon_name, location, entering_malaysia, notes, created_by)
          OUTPUT INSERTED.id
          VALUES (@job_code, @account_id, @account_name, @customer_name, @customer_phone,
            CONVERT(date, @job_date, 23), @start_time, @end_time, @job_type, @driver_name, @subcon_id, @subcon_name, @location, @entering_malaysia, @notes, @created_by)
        `);
      const created = await new sql.Request(tx).input('id', sql.UniqueIdentifier, inserted.recordset[0].id)
        .query<ChauffeurRow>(`SELECT ${CHAUFFEUR_COLUMNS} FROM dbo.fc_chauffeur_jobs WHERE id = @id`);
      row = created.recordset[0];
      await tx.commit();
    } catch (error) {
      await tx.rollback().catch((e) => console.error('[chauffeur-jobs POST] rollback failed:', e));
      throw error;
    }

    logActionAudit(user, {
      action: 'CREATE', module: 'limousine', recordTable: 'fc_chauffeur_jobs', recordId: row.id,
      summary: `Created chauffeur job #${row.job_code} for ${accountName} on ${d.jobDate} ${d.startTime}–${d.endTime}${d.jobType === 'OUTSOURCE' ? (subconName ? ` — Farm-Out: ${subconName}` : ' — Farm-Out') : d.driverName ? ` — ${d.driverName}` : ''}`,
    }).catch((e) => console.error('[chauffeur-jobs POST] audit failed:', e));

    return NextResponse.json({ success: true, data: toChauffeurJob(row) }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    if (isMissingTable(error)) return NextResponse.json({ success: false, error: MISSING_CHAUFFEUR_TABLES }, { status: 503 });
    console.error('[chauffeur-jobs POST]', error);
    return NextResponse.json({ success: false, error: 'Failed to create chauffeur job' }, { status: 500 });
  }
}
