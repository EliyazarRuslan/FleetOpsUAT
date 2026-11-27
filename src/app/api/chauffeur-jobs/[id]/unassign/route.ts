import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { sql } from '@/lib/db';
import { requireModuleAction } from '@/server/accessControl';
import { logActionAudit } from '@/server/audit';
import { isMissingTable } from '@/server/limousineOptions';
import { CHAUFFEUR_COLUMNS, CHAUFFEUR_WRITE_ROLES, loadEditableChauffeurJob, MISSING_CHAUFFEUR_TABLES, toChauffeurJob, type ChauffeurRow } from '@/server/chauffeurJobs';

/** POST — Unassign: blank the chauffeur job's driver (In-House) or subcon
 *  (Farm-Out); everything else stays. The job then reads Unassigned until one is set again. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireModuleAction(request, 'limousine', 'create-job', { legacyRoles: CHAUFFEUR_WRITE_ROLES });
    const { id } = await params;
    const loaded = await loadEditableChauffeurJob(id);
    if ('error' in loaded) return NextResponse.json({ success: false, error: loaded.error }, { status: loaded.status });

    const updated = await loaded.pool.request()
      .input('id', sql.UniqueIdentifier, id)
      .input('updated_by', sql.Int, user.userId)
      .query<ChauffeurRow>(`
        UPDATE dbo.fc_chauffeur_jobs SET driver_name = NULL, subcon_id = NULL, subcon_name = NULL, updated_by = @updated_by, updated_at = GETDATE() WHERE id = @id AND status <> 'COMPLETED';
        SELECT ${CHAUFFEUR_COLUMNS} FROM dbo.fc_chauffeur_jobs WHERE id = @id;
      `);

    logActionAudit(user, {
      action: 'UPDATE', module: 'limousine', recordTable: 'fc_chauffeur_jobs', recordId: id,
      fieldName: loaded.job.jobType === 'OUTSOURCE' ? 'subcon_name' : 'driver_name',
      oldValue: (loaded.job.jobType === 'OUTSOURCE' ? loaded.job.subconName : loaded.job.driverName) || undefined,
      summary: `Unassigned chauffeur job #${loaded.job.jobCode} (${loaded.job.jobType === 'OUTSOURCE' ? 'subcon' : 'driver'} cleared)`,
    }).catch((e) => console.error('[chauffeur-jobs unassign] audit failed:', e));

    return NextResponse.json({ success: true, data: toChauffeurJob(updated.recordset[0]) });
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    if (isMissingTable(error)) return NextResponse.json({ success: false, error: MISSING_CHAUFFEUR_TABLES }, { status: 503 });
    console.error('[chauffeur-jobs unassign]', error);
    return NextResponse.json({ success: false, error: 'Failed to unassign chauffeur job' }, { status: 500 });
  }
}
