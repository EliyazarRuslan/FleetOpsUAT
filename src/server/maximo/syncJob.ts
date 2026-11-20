// Makes Maximo match one job's approved quotations: create, adopt, update, hold, or record why not (spec §4.3).
import { HeldError, RejectedError } from '@/lib/maximo/errors';
import { isExhausted, MAX_ATTEMPTS } from '@/lib/maximo/backoff';
import { buildIntent } from '@/lib/maximo/intent';
import {
  MOCK_ORIGIN, MOCK_WONUM_PREFIX, type HoldCode, type JobSnapshot, type MaximoAsset, type WorkOrderRef,
} from '@/lib/maximo/types';
import type { MaximoPorts } from './gateway';
import type { LinkRow, markFailed, markHeld, markRetry, markSynced, saveLink } from './store';

export type SyncOutcome =
  | { kind: 'SYNCED'; action: 'CREATE' | 'ADOPT' | 'UPDATE'; wonum: string }
  | { kind: 'HELD'; code: HoldCode; message: string; firstAlert: boolean }
  | { kind: 'RETRY'; message: string }
  | { kind: 'FAILED'; message: string; firstAlert: boolean };

export interface SyncStore {
  saveLink: typeof saveLink;
  markSynced: typeof markSynced;
  markHeld: typeof markHeld;
  markRetry: typeof markRetry;
  markFailed: typeof markFailed;
}

export interface SyncDeps {
  ports: MaximoPorts;
  siteIds: readonly string[];
  backfillQuotations: boolean;
  loadJob: (workshopJobId: string) => Promise<JobSnapshot | null>;
  store: SyncStore;
}

type Synced = Extract<SyncOutcome, { kind: 'SYNCED' }>;

/** A job whose approved quotations are all known: signature and money are present. */
type PricedJob = JobSnapshot & { sig: string; subtotal: string; total: string };

const isPriced = (job: JobSnapshot): job is PricedJob =>
  job.approved.length > 0 && job.sig !== null && job.subtotal !== null && job.total !== null;

const hasMockOrigin = (row: LinkRow): boolean => row.origin === MOCK_ORIGIN;
const hasMockNumber = (row: LinkRow): boolean => row.wonum?.startsWith(MOCK_WONUM_PREFIX) ?? false;

/** Live mode holds a link with either mock mark; mock mode touches only a link with both (spec §5.7). */
function linkHold(row: LinkRow, mode: 'mock' | 'live'): HoldCode | null {
  if (mode === 'live') return hasMockOrigin(row) || hasMockNumber(row) ? 'MOCK_LINK' : null;
  if (row.wonum === null) return null;
  return hasMockOrigin(row) && hasMockNumber(row) ? null : 'LIVE_LINK';
}

async function createOrAdopt(row: LinkRow, job: PricedJob, deps: SyncDeps): Promise<Synced> {
  const { ports, store, siteIds } = deps;
  if (job.jobStatus.trim().toUpperCase() === 'CANCELLED') throw new HeldError('JOB_CANCELLED');
  if (job.existingWoNumber?.trim()) throw new HeldError('EXISTING_WO_NUMBER');
  if (!job.plate?.trim()) throw new HeldError('PLATE_MISSING');
  const asset: MaximoAsset = await ports.resolveAsset(job.plate);
  const intent = buildIntent(job, asset);
  const mock = ports.gateway.mode === 'mock';
  const link = (ref: WorkOrderRef, origin: 'CREATED' | 'ADOPTED') => store.saveLink(row.workshopJobId, {
    wonum: ref.wonum, siteid: ref.siteid, assetnum: asset.assetnum,
    origin: mock ? MOCK_ORIGIN : origin, backfillQuotations: deps.backfillQuotations,
  });

  const found = await ports.gateway.findWorkOrder(job.workshopJobId, siteIds);
  if (found) {
    await link(found, 'ADOPTED');
    await ports.gateway.updateWorkOrder(found, intent);
    return { kind: 'SYNCED', action: 'ADOPT', wonum: found.wonum };
  }
  const created = await ports.gateway.createWorkOrder(intent);
  await link(created, 'CREATED');
  return { kind: 'SYNCED', action: 'CREATE', wonum: created.wonum };
}

async function mapError(error: unknown, row: LinkRow, store: SyncStore): Promise<SyncOutcome> {
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof HeldError) {
    return { kind: 'HELD', code: error.code, message, ...(await store.markHeld(row.workshopJobId, error.code, message)) };
  }
  if (error instanceof RejectedError) {
    return { kind: 'FAILED', message, ...(await store.markFailed(row.workshopJobId, message, row.desiredSig)) };
  }
  console.error(`[maximo] sync of job ${row.workshopJobId} failed (attempt ${row.attempts})`, error);
  if (isExhausted(row.attempts)) {
    const gaveUp = `Gave up after ${MAX_ATTEMPTS} tries: ${message}`;
    return { kind: 'FAILED', message: gaveUp, ...(await store.markFailed(row.workshopJobId, gaveUp, row.desiredSig)) };
  }
  await store.markRetry(row.workshopJobId, row.attempts, message);
  return { kind: 'RETRY', message };
}

async function run(row: LinkRow, deps: SyncDeps): Promise<SyncOutcome> {
  const job = await deps.loadJob(row.workshopJobId);
  if (!job) throw new HeldError('JOB_MISSING');
  if (!isPriced(job)) throw new HeldError('NO_APPROVED_QUOTATION');
  const hold = linkHold(row, deps.ports.gateway.mode);
  if (hold) throw new HeldError(hold);

  let result: Synced;
  if (row.wonum === null) {
    result = await createOrAdopt(row, job, deps);
  } else {
    if (!row.assetnum || !row.siteid) {
      const message = 'Link is incomplete: work order number without site or asset';
      return { kind: 'FAILED', message, ...(await deps.store.markFailed(row.workshopJobId, message, row.desiredSig)) };
    }
    const intent = buildIntent(job, { assetnum: row.assetnum, siteid: row.siteid, agreement: null, customer: null });
    await deps.ports.gateway.updateWorkOrder({ wonum: row.wonum, siteid: row.siteid }, intent);
    result = { kind: 'SYNCED', action: 'UPDATE', wonum: row.wonum };
  }
  await deps.store.markSynced(row.workshopJobId, {
    sig: job.sig, subtotal: job.subtotal, total: job.total, action: result.action, wonum: result.wonum,
  });
  return result;
}

/** Never throws: every failure becomes an outcome, and a failing store call becomes RETRY (the lease expires). */
export async function syncJob(row: LinkRow, deps: SyncDeps): Promise<SyncOutcome> {
  try {
    return await run(row, deps);
  } catch (error) {
    try {
      return await mapError(error, row, deps.store);
    } catch (storeError) {
      console.error(`[maximo] could not record the outcome for job ${row.workshopJobId}`, storeError);
      return { kind: 'RETRY', message: storeError instanceof Error ? storeError.message : String(storeError) };
    }
  }
}
