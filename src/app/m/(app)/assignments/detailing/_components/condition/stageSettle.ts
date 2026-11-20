// What must be true before the marking card may mount for a stage.
//
// The card (the voucher editor's own) keeps its marks in its own state and
// only starts from what it is handed. The job sheet unmounts it on Done, so
// every opening has to hand it the latest state this phone produced — or the
// next save would leave out marks an earlier sheet session saved or queued.
// That state is, in order:
//   1. the phone draft (written before every save; it stays while the save is
//      on the wire or queued, and is removed when a live save lands);
//   2. a save still on the wire whose phone draft an earlier save's landing
//      removed (a "loose" stage) — wait for it to leave the wire;
//   3. that save, queued — its queued body;
//   4. else the server copy, which must have been read after this phone's
//      last save landed (for a loose stage: after its save left the wire and
//      the queue).
import type { QueryClient } from '@tanstack/react-query';
import { isInFlight, listQueued } from '@/lib/offline/queue';
import { conditionQueueId, type ConditionPayload } from '@/lib/offline/vehicleCondition';
import type { LocalDraft } from '@/app/m/(app)/voucher-forms/_components/condition/conditionApi';
import { conditionsQueryKey, draftsQueryPrefix } from '@/app/m/(app)/voucher-forms/_components/condition/useVoucherConditions';
import { isLoose, readConditionsFresh, rereadDrafts, serverMovedOn, serverCopyCurrent, setLoose } from './conditionQueries';

/** Longest a press waits on a save or a read still on the wire before it gives up (the driver can press again). */
const WAIT_MS = 15_000;
const POLL_MS = 100;

/** The part of the drafts read (useVoucherConditions) this module looks at. */
interface DraftsRead {
  drafts?: readonly (readonly [string, LocalDraft])[];
}

export type StageStart =
  /** Open the sheet. `queuedCopy` = the stage's latest state is a queued save with no phone draft left. */
  | { ready: true; queuedCopy: LocalDraft | null }
  /** The stage's latest state could not be made sure of — do not open. */
  | { ready: false };

const OPEN: StageStart = { ready: true, queuedCopy: null };

function waitUntil(done: () => boolean, timeoutMs: number): Promise<boolean> {
  const started = Date.now();
  return new Promise((resolve) => {
    const check = () => {
      if (done()) resolve(true);
      else if (Date.now() - started >= timeoutMs) resolve(false);
      else setTimeout(check, POLL_MS);
    };
    check();
  });
}

function hasPhoneDraft(qc: QueryClient, voucherId: string, sectionKey: string): boolean {
  return qc
    .getQueriesData<DraftsRead>({ queryKey: draftsQueryPrefix(voucherId) })
    .some(([, read]) => read?.drafts?.some(([key]) => key === sectionKey) ?? false);
}

/** The stage's queued save, as a draft. Never throws: an unreadable queue reads as nothing queued. */
async function queuedCopyOf(queueId: string): Promise<LocalDraft | null> {
  try {
    const item = (await listQueued()).find((queued) => queued.id === queueId);
    return item ? { payload: item.body as ConditionPayload, savedAt: item.createdAt } : null;
  } catch (err) {
    console.error('[job-marking] could not read the offline queue', err);
    return null;
  }
}

/** The server copy in the cache is from after this phone's last landed save — waiting for, or making, that read. */
async function serverCopyReady(qc: QueryClient, voucherId: string): Promise<boolean> {
  // A read on the wire (not one paused offline, which may never settle).
  await waitUntil(() => qc.getQueryState(conditionsQueryKey(voucherId))?.fetchStatus !== 'fetching', WAIT_MS);
  if (serverCopyCurrent(qc, voucherId)) return true;
  try {
    await readConditionsFresh(qc, voucherId);
    return true;
  } catch (err) {
    console.error('[job-marking] could not read back the saved stage', err);
    return false;
  }
}

/**
 * Brings the block's data to the stage's latest state and says whether the
 * card may mount on it. Call with no card mounted for the stage; mount in the
 * same tick it resolves.
 */
export async function settleStage(qc: QueryClient, voucherId: string, sectionKey: string): Promise<StageStart> {
  const queueId = conditionQueueId(voucherId, sectionKey);
  await rereadDrafts(qc, voucherId);
  if (!hasPhoneDraft(qc, voucherId, sectionKey) && isInFlight(queueId)) {
    setLoose(qc, voucherId, sectionKey, true);
    if (!(await waitUntil(() => !isInFlight(queueId), WAIT_MS))) return { ready: false };
  }
  // These two reads also let a save that has just left the wire finish its
  // bookkeeping: it has reported its landing by the time the second returns.
  const queuedCopy = await queuedCopyOf(queueId);
  await rereadDrafts(qc, voucherId);
  if (hasPhoneDraft(qc, voucherId, sectionKey)) {
    setLoose(qc, voucherId, sectionKey, false);
    return OPEN;
  }
  if (queuedCopy) return { ready: true, queuedCopy };
  if (isLoose(qc, voucherId, sectionKey)) {
    // Its save is off the wire and out of the queue: it is on the server, in no read made so far.
    serverMovedOn(qc, voucherId);
    setLoose(qc, voucherId, sectionKey, false);
  }
  return (await serverCopyReady(qc, voucherId)) ? OPEN : { ready: false };
}
