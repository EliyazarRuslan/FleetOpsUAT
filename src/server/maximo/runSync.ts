// Scheduled entry point of the work-order sync (spec 2026-11-20 §4.3, §5). Never throws.
import { getReadPool } from '@/lib/db';
import {
  BACKFILL_QUOTATION_WO_NUM, maximoPilotVendorIds, maximoSiteIds, maximoSyncMode, maximoSyncStartAt, type MaximoSyncMode,
} from './config';
import { alertOutcome } from './alerts';
import { maximoPorts } from './gateway';
import { loadJobSnapshot } from './jobSnapshot';
import { hasMaximoSyncSchema } from './schema';
import {
  claimNext, findStaleJobs, markDesired, markFailed, markHeld, markRetry, markSynced, saveLink, type LinkRow,
} from './store';
import { SYNC_SOURCE, writeMaximoSyncState } from './syncState';
import { syncJob, type SyncOutcome } from './syncJob';

export const SWEEP_LIMIT = 200;
export const MAX_JOBS_PER_TICK = 20;
export const TICK_BUDGET_MS = 45_000;
/**
 * How long a claimed row stays out of other workers' reach. It must outlast the slowest single attempt as a
 * whole — connect, the Fabric asset read, the gateway call and the store writes — not only the gateway call:
 * a lease that runs out mid-attempt lets a second worker claim the same job and create a second work order.
 */
export const LEASE_SECONDS = 600;

export interface SyncRunResult {
  skipped: 'off' | 'no-schema' | 'busy' | null;
  marked: number;
  synced: number;
  held: number;
  retried: number;
  failed: number;
}

export type AlertFn = (row: LinkRow, outcome: SyncOutcome) => Promise<void>;

const ZERO = { marked: 0, synced: 0, held: 0, retried: 0, failed: 0 } as const;

async function markStale(counts: { marked: number }): Promise<void> {
  const stale = await findStaleJobs({
    startAt: maximoSyncStartAt(),
    pilotVendorIds: maximoPilotVendorIds(),
    limit: SWEEP_LIMIT,
  });
  const results = await Promise.allSettled(stale.map((job) => markDesired(job.workshopJobId, job.sig)));
  results.forEach((result, i) => {
    if (result.status === 'fulfilled') {
      counts.marked += 1;
    } else {
      console.error('[maximo] markDesired failed for job', stale[i].workshopJobId, result.reason);
    }
  });
}

async function raiseAlert(alert: AlertFn, row: LinkRow, outcome: SyncOutcome): Promise<void> {
  if ((outcome.kind !== 'HELD' && outcome.kind !== 'FAILED') || !outcome.firstAlert) return;
  try {
    await alert(row, outcome);
  } catch (e) {
    console.error('[maximo] alert failed for job', row.workshopJobId, e);
  }
}

/** One run at a time per process: a tick that arrives while the previous one is still going returns at once. */
let inFlight = false;

export async function runMaximoSync(deps: { alert?: AlertFn } = {}): Promise<SyncRunResult> {
  const mode = maximoSyncMode();
  if (mode === 'off') return { skipped: 'off', ...ZERO };
  if (inFlight) return { skipped: 'busy', ...ZERO };
  inFlight = true;
  try {
    return await runOnce(mode, deps.alert ?? alertOutcome);
  } finally {
    inFlight = false;
  }
}

async function runOnce(mode: Exclude<MaximoSyncMode, 'off'>, alert: AlertFn): Promise<SyncRunResult> {
  const counts = { ...ZERO };
  let failure: unknown = null;
  try {
    if (!(await hasMaximoSyncSchema(await getReadPool()))) return { skipped: 'no-schema', ...ZERO };
    const startedAt = Date.now();
    await markStale(counts);

    const syncDeps = {
      ports: maximoPorts(mode),
      siteIds: maximoSiteIds(),
      backfillQuotations: BACKFILL_QUOTATION_WO_NUM,
      loadJob: loadJobSnapshot,
      store: { saveLink, markSynced, markHeld, markRetry, markFailed },
    };
    let processed = 0;
    while (processed < MAX_JOBS_PER_TICK && Date.now() - startedAt < TICK_BUDGET_MS) {
      const row = await claimNext(LEASE_SECONDS);
      if (!row) break;
      processed += 1;
      const outcome = await syncJob(row, syncDeps);
      if (outcome.kind === 'SYNCED') counts.synced += 1;
      else if (outcome.kind === 'HELD') counts.held += 1;
      else if (outcome.kind === 'RETRY') counts.retried += 1;
      else counts.failed += 1;
      await raiseAlert(alert, row, outcome);
    }
  } catch (e) {
    failure = e;
    console.error('[maximo] sync run failed:', e);
  }

  const summary = `marked ${counts.marked} · synced ${counts.synced} · held ${counts.held} · retried ${counts.retried} · failed ${counts.failed}`;
  await writeMaximoSyncState(SYNC_SOURCE.sync, {
    status: failure ? 'ERROR' : 'OK',
    count: counts.synced,
    message: failure ? `${summary} · ${failure instanceof Error ? failure.message : String(failure)}` : summary,
  });
  return { skipped: null, ...counts };
}
