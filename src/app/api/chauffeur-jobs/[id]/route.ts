import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { sql } from '@/lib/db';
import { requireModuleAction } from '@/server/accessControl';
import { logActionAudit } from '@/server/audit';
import { isMissingTable } from '@/server/limousineOptions';
import {
  ACCOUNT_NOT_FOUND, bindChauffeurFields, CHAUFFEUR_COLUMNS, CHAUFFEUR_WRITE_ROLES, chauffeurJobSchema, chauffeurSubconName, resolveChauffeurAccount, loadEditableChauffeurJob, MISSING_CHAUFFEUR_TABLES, SUBCON_NOT_FOUND, toChauffeurJob, type ChauffeurRow,
} from '@/server/chauffeurJobs';

function fail(error: unknown, label: string) {
  if (error instanceof AuthError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
  if (isMissingTable(error)) return NextResponse.json({ success: false, error: MISSING_CHAUFFEUR_TABLES }, { status: 503 });
  console.error(`[chauffeur-jobs ${label}]`, error);
  return NextResponse.json({ success: false, error: 'Failed to update chauffeur job' }, { status: 500 });
}

/** PUT — edit a chauffeur job (its code is fixed). A Completed job may be
 *  edited too, and stays Completed (stored, so the new times / driver can't undo it). */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireModuleAction(request, 'limousine', 'create-job', { legacyRoles: CHAUFFEUR_WRITE_ROLES });
    const { id } = await params;
    const parsed = chauffeurJobSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message || 'Invalid job' }, { status: 400 });
    const loaded = await loadEditableChauffeurJob(id, { allowCompleted: true });
    if ('error' in loaded) return NextResponse.json({ success: false, error: loaded.error }, { status: loaded.status });
    const d = parsed.data;
    const accountName = await resolveChauffeurAccount(loaded.pool, d.accountId);
    if (!accountName) return NextResponse.json({ success: false, error: ACCOUNT_NOT_FOUND }, { status: 400 });
    const subconName = await chauffeurSubconName(loaded.pool, d);
    if (subconName === null) return NextResponse.json({ success: false, error: SUBCON_NOT_FOUND }, { status: 400 });

    const updated = await bindChauffeurFields(loaded.pool.request(), d, accountName, subconName)
      .input('id', sql.UniqueIdentifier, id)
      .input('updated_by', sql.Int, user.userId)
      .input('loaded_status', sql.VarChar(20), loaded.job.status)
      .input('new_status', sql.VarChar(20), loaded.completed ? 'COMPLETED' : loaded.job.status)
      .query<ChauffeurRow>(`
        UPDATE dbo.fc_chauffeur_jobs
        SET account_id = @account_id, account_name = @account_name, customer_name = @customer_name, customer_phone = @customer_phone,
            job_date = CONVERT(date, @job_date, 23), start_time = @start_time, end_time = @end_time, job_type = @job_type, driver_name = @driver_name,
            subcon_id = @subcon_id, subcon_name = @subcon_name,
            location = @location, entering_malaysia = @entering_malaysia, notes = @notes, status = @new_status,
            updated_by = @updated_by, updated_at = GETDATE()
        WHERE id = @id AND status = @loaded_status;
        SELECT @@ROWCOUNT AS changed;
        SELECT ${CHAUFFEUR_COLUMNS} FROM dbo.fc_chauffeur_jobs WHERE id = @id;
      `);
    const recordsets = updated.recordsets as unknown as [{ changed: number }[], ChauffeurRow[]];
    if (!recordsets[0][0]?.changed) return NextResponse.json({ success: false, error: 'The job changed while you were editing — reload and try again' }, { status: 409 });
    const row = recordsets[1][0];

    logActionAudit(user, {
      action: 'UPDATE', module: 'limousine', recordTable: 'fc_chauffeur_jobs', recordId: id,
      oldValue: JSON.stringify(loaded.job), newValue: JSON.stringify(d), summary: `Edited chauffeur job #${loaded.job.jobCode}`,
    }).catch((e) => console.error('[chauffeur-jobs PUT] audit failed:', e));

    return NextResponse.json({ success: true, data: toChauffeurJob(row) });
  } catch (error) {
    return fail(error, 'PUT');
  }
}

/** DELETE — remove a chauffeur job and its charge lines (one transaction). */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireModuleAction(request, 'limousine', 'create-job', { legacyRoles: CHAUFFEUR_WRITE_ROLES });
    const { id } = await params;
    const loaded = await loadEditableChauffeurJob(id);
    if ('error' in loaded) return NextResponse.json({ success: false, error: loaded.error }, { status: loaded.status });

    await loaded.pool.request().input('id', sql.UniqueIdentifier, id).query(`
      SET XACT_ABORT ON;
      BEGIN TRANSACTION;
      DELETE FROM dbo.fc_chauffeur_job_charges WHERE job_id = @id;
      DELETE FROM dbo.fc_chauffeur_jobs WHERE id = @id;
      COMMIT TRANSACTION;
    `);

    logActionAudit(user, {
      action: 'DELETE', module: 'limousine', recordTable: 'fc_chauffeur_jobs', recordId: id,
      oldValue: JSON.stringify(loaded.job), summary: `Deleted chauffeur job #${loaded.job.jobCode}`,
    }).catch((e) => console.error('[chauffeur-jobs DELETE] audit failed:', e));

    return NextResponse.json({ success: true });
  } catch (error) {
    return fail(error, 'DELETE');
  }
}
