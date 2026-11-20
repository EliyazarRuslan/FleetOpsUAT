// Makes Maximo match one job's approved quotations: create, adopt, update, hold, or record why not (spec §4.3).
import { HeldError, RejectedError } from '@/lib/maximo/errors';
import { isExhausted, MAX_ATTEMPTS } from '@/lib/maximo/backoff';
import { buildIntent } from '@/lib/maximo/intent';
import type { HoldCode, JobSnapshot, MaximoAsset, WorkOrderRef } from '@/lib/maximo/types';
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

const isMockLink = (row: LinkRow): boolean => row.origin === 'MOCK' || (row.wonum?.startsWith('MOCK-') ?? false);

async function createOrAdopt(row: LinkRow, job: JobSnapshot, deps: SyncDeps): Promise<Synced> {
  const { ports, store, siteIds } = deps;
  if (job.existingWoNumber?.trim()) throw new HeldError('EXISTING_WO_NUMBER');
  if (!job.plate?.trim()) throw new HeldError('PLATE_MISSING');
  const asset: MaximoAsset = await ports.resolveAsset(job.plate);
  const intent = buildIntent(job, asset);
  const mock = ports.gateway.mode === 'mock';
  const link = (ref: WorkOrderRef, origin: 'CREATED' | 'ADOPTED') => store.saveLink(row.workshopJobId, {
    wonum: ref.wonum, siteid: ref.siteid, assetnum: asset.assetnum,
    origin: mock ? 'MOCK' : origin, backfillQuotations: deps.backfillQuotations,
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
  if (job.approved.length === 0 || job.sig === null) throw new HeldError('NO_APPROVED_QUOTATION');
  if (isMockLink(row) && deps.ports.gateway.mode === 'live') throw new HeldError('MOCK_LINK');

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
    sig: job.sig, subtotal: job.subtotal ?? '', total: job.total ?? '', action: result.action, wonum: result.wonum,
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
