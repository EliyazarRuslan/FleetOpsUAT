// Back-To-Back rows for the office (Command Center "Needs you" chip and the
// job detail panel): the ledger rows plus days pending (the report's rule —
// a chain counts from its first link) and the jobs' current statuses, so an
// OPEN row whose B job already closed some other way can be flagged for the
// office to confirm A. Reads only (read pool); every value bound.
import { getReadPool, sql } from '@/lib/db';
import type { BackToBackRecord } from '@/lib/backToBack/types';
import type { BackToBackOfficeRow } from '@/lib/backToBack/office';
import { daysPending } from '@/server/reports/defs/back-to-back';
import { BACK_TO_BACK_LIST_MAX_LIMIT, listBackToBack } from './ledger';

/** Job statuses that end a job: an OPEN row on such a B job needs the office. */
const CLOSED_JOB_STATUSES: ReadonlySet<string> = new Set(['COMPLETED', 'CANCELLED', 'FAILED']);

type JobFacts = { status: string | null; ref: string | null };

/** Current status + job ref of each job id (bound one by one; at most a few hundred). */
async function jobFacts(ids: readonly string[]): Promise<Map<string, JobFacts>> {
  const unique = [...new Set(ids.filter(Boolean))];
  const out = new Map<string, JobFacts>();
  if (unique.length === 0) return out;
  const pool = await getReadPool();
  const req = pool.request();
  const names = unique.map((id, i) => {
    req.input(`job${i}`, sql.NVarChar(100), id);
    return `@job${i}`;
  });
  const r = await req.query<{ id: string; status: string | null; detail_id: string | null }>(
    `SELECT id, status, detail_id FROM fc_detailing_jobs WHERE id IN (${names.join(',')})`,
  );
  for (const row of r.recordset) {
    out.set(String(row.id), { status: row.status ? String(row.status).toUpperCase() : null, ref: row.detail_id ?? null });
  }
  return out;
}

/** Chain roots' start times, by id (roots may fall outside the listed rows). */
async function rootStarts(rows: readonly BackToBackRecord[]): Promise<Map<number, string | null>> {
  const listed = new Map(rows.map((r) => [r.id, r.createdAt] as const));
  const missing = [...new Set(rows.map((r) => r.chainRootId).filter((id): id is number => id != null && !listed.has(id)))];
  const roots = missing.length > 0 ? await listBackToBack({ ids: missing, limit: missing.length }) : [];
  return new Map([...listed, ...roots.map((r) => [r.id, r.createdAt] as const)]);
}

/** Pure: one ledger row with its days pending and job facts. */
export function toOfficeRow(
  row: BackToBackRecord,
  starts: ReadonlyMap<number, string | null>,
  jobs: ReadonlyMap<string, JobFacts>,
  nowMs: number,
): BackToBackOfficeRow {
  const root = row.chainRootId != null ? starts.get(row.chainRootId) ?? null : null;
  const bJob = row.bJobId ? jobs.get(row.bJobId) : undefined;
  const source = jobs.get(row.sourceJobId);
  return {
    ...row,
    photoUrl: row.photoUrl && /^\/uploads\//.test(row.photoUrl) && !row.photoUrl.includes('..') ? row.photoUrl : null,
    daysPending: daysPending(row, root, nowMs),
    sourceJobStatus: source?.status ?? null,
    sourceJobRef: source?.ref ?? null,
    bJobStatus: bJob?.status ?? null,
    bJobRef: bJob?.ref ?? null,
    bJobClosed: row.status === 'OPEN' && CLOSED_JOB_STATUSES.has(bJob?.status ?? ''),
  };
}

async function enrich(rows: BackToBackRecord[]): Promise<BackToBackOfficeRow[]> {
  const [starts, jobs] = await Promise.all([
    rootStarts(rows),
    jobFacts(rows.flatMap((r) => [r.sourceJobId, r.bJobId ?? ''])),
  ]);
  const now = Date.now();
  return rows.map((r) => toOfficeRow(r, starts, jobs, now));
}

/** Every row naming the job as source or B job, newest first. */
export async function backToBackRowsForJob(jobId: string): Promise<BackToBackOfficeRow[]> {
  return enrich(await listBackToBack({ jobId, limit: BACK_TO_BACK_LIST_MAX_LIMIT }));
}

/** Every OPEN row, whatever its B job's status (the Needs-you chip), oldest pending first. */
export async function openBackToBackRows(): Promise<BackToBackOfficeRow[]> {
  const rows = await enrich(await listBackToBack({ status: 'OPEN', limit: BACK_TO_BACK_LIST_MAX_LIMIT }));
  return rows.toSorted((a, b) => b.daysPending - a.daysPending);
}
