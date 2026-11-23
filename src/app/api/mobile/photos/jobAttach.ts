// A detailing-job photo, put on its job as it is stored.
//
// The job form used to be the only thing that attached a photo: it sent the
// uploaded urls with Save / Submit / Completed Job. A photo that could not go
// up at that moment (no signal, a failed request) was queued on the phone and
// uploaded later — after the form had already sent its list, so it reached
// storage and never the job. The upload now says which job and which group of
// the form it belongs to, and it is attached here, whenever it arrives.
import { getPool, sql } from '@/lib/db';
import { JOB_PHOTO_GROUPS, type ChecklistCategory, type JobPhotoGroup } from '@/lib/detailingChecklist';
import { appendVisitPhotos, mergeChecklistPhotos, mergeDetailingJobPhotoUrls } from '@/server/detailingPhotos';
import { bindJobAccessCaller, isCallerAssignedToJob, JOB_ACCESS_COLUMNS, type JobAccessCaller, type JobAccessRow } from '@/server/mobile/jobAccessRule';

/** The upload's `photoGroup` field, or null when absent / not one of the groups. */
export function parseJobPhotoGroup(raw: unknown): JobPhotoGroup | null {
  const value = typeof raw === 'string' ? raw.trim() : '';
  return (JOB_PHOTO_GROUPS as readonly string[]).includes(value) ? (value as JobPhotoGroup) : null;
}

export type JobAttachOutcome = 'attached' | 'not-on-job';

/**
 * Attach `url` to the job: the job's photo list always, plus the caller's
 * current visit (`visit`) or the tagged group. Idempotent — every write is a
 * set-merge, so the form's own Save naming the same url, or a replay of the
 * same upload, changes nothing.
 *
 * Only a caller on the job attaches (same rule as the other job writes);
 * anyone else's upload is stored and left unattached. The job row is locked
 * for the three merges, so a burst of uploads for one job cannot overwrite
 * each other's lists.
 */
export async function attachJobPhoto(jobId: string, caller: JobAccessCaller, group: JobPhotoGroup, url: string): Promise<JobAttachOutcome> {
  const pool = await getPool();
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const job = (await bindJobAccessCaller(tx.request(), caller)
      .input('id', sql.NVarChar(100), jobId)
      .query<JobAccessRow>(`SELECT ${JOB_ACCESS_COLUMNS} FROM fc_detailing_jobs j WITH (UPDLOCK, HOLDLOCK) WHERE j.id = @id`)).recordset[0];
    if (!job || !isCallerAssignedToJob(job, caller)) {
      await tx.rollback();
      return 'not-on-job';
    }
    await mergeDetailingJobPhotoUrls(jobId, [url], tx);
    if (group === 'visit') await appendVisitPhotos(jobId, { fullName: caller.fullName ?? null, email: caller.email }, [url], tx);
    else await mergeChecklistPhotos(jobId, { [group]: [url] } satisfies Partial<Record<ChecklistCategory, string[]>>, tx);
    await tx.commit();
    return 'attached';
  } catch (err) {
    await tx.rollback().catch((rollbackErr: unknown) => console.error('[mobile-photos] job attach rollback failed', rollbackErr));
    throw err;
  }
}
