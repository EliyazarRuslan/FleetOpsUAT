// Back-To-Back facts on the phone's job cards (context 2026-12-02): whether
// the feature is set up (fc_back_to_back exists), and how each job is tied to
// a Back-To-Back — the source (R's job, with its B job) and/or a B job (with
// its parent). UNDONE rows tie nothing. One batched read on the read pool;
// any failure leaves Back-To-Back off on the cards and is logged.
import { sql } from '@/lib/db';
import { BACK_TO_BACK_LIMITS as L } from '@/lib/backToBack/types';
import { backToBackRoleOf, type BackToBackRole } from '@/lib/backToBack/signRules';
import { hasBackToBackTable } from './schema';

type Executor = { request: () => sql.Request };

export interface BackToBackCardFacts {
  backToBackEnabled: boolean;
  backToBackRole: BackToBackRole | null;
  /** B job: the job A was handed out on (the row's source). */
  backToBackParentJobId: string | null;
  /** Source job: the B job its Back-To-Back created. */
  backToBackBJobId: string | null;
  /** An OPEN row this job STARTED (source) — the scope's open check, same rule as
   *  jobScope (ledger.openBackToBackByRole 'source'): a B job may chain. */
  hasOpenBackToBack: boolean;
}

export interface BackToBackLinkRow {
  id: number;
  sourceJobId: string;
  bJobId: string | null;
  status: string;
}

const OFF: BackToBackCardFacts = {
  backToBackEnabled: false,
  backToBackRole: null,
  backToBackParentJobId: null,
  backToBackBJobId: null,
  hasOpenBackToBack: false,
};

/** The facts of one job from the rows that name it (UNDONE rows ignored; newest row wins). */
export function backToBackFactsFor(jobId: string, rows: readonly BackToBackLinkRow[]): BackToBackCardFacts {
  const live = rows.filter((r) => r.status !== 'UNDONE').toSorted((a, b) => b.id - a.id);
  const asSource = live.find((r) => r.sourceJobId === jobId && r.bJobId);
  const asB = live.find((r) => r.bJobId === jobId);
  const links = { parentJobId: asB?.sourceJobId ?? null, bJobId: asSource?.bJobId ?? null };
  return {
    backToBackEnabled: true,
    backToBackRole: backToBackRoleOf(links),
    backToBackParentJobId: links.parentJobId,
    backToBackBJobId: links.bJobId,
    hasOpenBackToBack: live.some((r) => r.status === 'OPEN' && r.sourceJobId === jobId),
  };
}

/** Rows naming any of the jobs, as source or B job (ids bound one per parameter). */
export async function loadBackToBackLinkRows(exec: Executor, jobIds: readonly string[]): Promise<BackToBackLinkRow[]> {
  const ids = [...new Set(jobIds.map((id) => id.trim()).filter((id) => id && id.length <= L.jobId))];
  if (ids.length === 0) return [];
  const req = exec.request();
  ids.forEach((id, i) => req.input(`j${i}`, sql.NVarChar(L.jobId), id));
  const list = ids.map((_, i) => `@j${i}`).join(', ');
  const r = await req.query<Record<string, unknown>>(
    `SELECT id, source_job_id, b_job_id, status FROM fc_back_to_back
     WHERE status <> 'UNDONE' AND (source_job_id IN (${list}) OR b_job_id IN (${list}))`,
  );
  return r.recordset.map((row) => ({
    id: Number(row.id),
    sourceJobId: String(row.source_job_id ?? ''),
    bJobId: row.b_job_id == null ? null : String(row.b_job_id),
    status: String(row.status ?? ''),
  }));
}

/**
 * The cards with their Back-To-Back facts. Table missing → Back-To-Back off
 * (the phone hides it). A read failure → off too, logged: the cards still load.
 */
export async function attachBackToBack<T extends { type: string; id: string }>(exec: Executor, cards: readonly T[]): Promise<T[]> {
  const jobs = cards.filter((c) => c.type === 'DETAILING');
  if (jobs.length === 0) return [...cards];
  try {
    if (!(await hasBackToBackTable(exec))) return cards.map((c) => (c.type === 'DETAILING' ? { ...c, ...OFF } : c));
    const rows = await loadBackToBackLinkRows(exec, jobs.map((c) => c.id));
    return cards.map((c) => (c.type === 'DETAILING' ? { ...c, ...backToBackFactsFor(c.id, rows) } : c));
  } catch (error) {
    console.error('[back-to-back] could not attach Back-To-Back facts to the job cards', error);
    return cards.map((c) => (c.type === 'DETAILING' ? { ...c, ...OFF } : c));
  }
}
