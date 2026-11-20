// What must be true before the marking card may mount for a stage.
//
// The card (the voucher editor's own) keeps its marks in its own state and
// only starts from what it is handed. The job sheet unmounts it on Done, so
// every opening has to hand it the latest state this phone produced — or the
// next save would leave out marks an earlier sheet session saved or queued.
//
// First, the voucher's conditions must have been read from the server in this
// app session (they are not kept across a reload, and a phone draft may be
// older than the server's copy): if not, they are read now, and the sheet
// stays shut if that fails. Then the stage's latest state is, in order:
//   1. the phone draft (written before every save; it stays while the save is
//      on the wire or queued, and is removed when a live save lands);
//   2. a save still on the wire whose phone draft an earlier save's landing
//      removed (a "loose" stage) — wait for it to leave the wire;
//   3. that save, queued — its queued body;
//   4. else the server copy, which must have been read after this phone's
//      last save landed (for a loose stage: after its save left the wire and
//      the queue).
import type { QueryClient } from '@tanstack/react-query';
import { isOfflineError } from '@/lib/mobile/client';
import { isInFlight, listQueued } from '@/lib/offline/queue';
import { conditionQueueId, type ConditionPayload } from '@/lib/offline/vehicleCondition';
import type { LocalDraft } from '@/app/m/(app)/voucher-forms/_components/condition/conditionApi';
import { conditionsQueryKey } from '@/app/m/(app)/voucher-forms/_components/condition/useVoucherConditions';
import {
  conditionsLoaded,
  isLoose,
  phoneDraftInCache,
  readConditionsFresh,
  rereadDrafts,
  serverMovedOn,
  serverCopyCurrent,
  setLoose,
} from './conditionQueries';

/** Longest a press waits on a save or a read still on the wire before it gives up (the driver can press again). */
const WAIT_MS = 15_000;
const POLL_MS = 100;
/** Longest the offline queue is given to answer. */
const QUEUE_READ_MS = 5_000;

export type StageStart =
  /** Open the sheet. `queuedCopy` = the stage's latest state is a queued save with no phone draft left. */
  | { ready: true; queuedCopy: LocalDraft | null }
  /**
   * Do not open. `connect` = the voucher's conditions have not been read in
   * this session and could not be read now; `latest` = the latest saved state
   * could not be made sure of.
   */
  | { ready: false; reason: 'connect' | 'latest' };

const OPEN: StageStart = { ready: true, queuedCopy: null };
const NOT_LOADED: StageStart = { ready: false, reason: 'connect' };
const NOT_SURE: StageStart = { ready: false, reason: 'latest' };
const UNANSWERED = 'unanswered' as const;

const conditionsOnTheWire = (qc: QueryClient, voucherId: string): boolean =>
  qc.getQueryState(conditionsQueryKey(voucherId))?.fetchStatus === 'fetching';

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

const hasPhoneDraft = (qc: QueryClient, voucherId: string, sectionKey: string): boolean =>
  phoneDraftInCache(qc, voucherId, sectionKey) !== null;

/**
 * The stage's queued save, as a draft. Never throws: an unreadable queue reads
 * as nothing queued (nothing could have been queued in it either); one that
 * does not answer in time is `UNANSWERED` — what it holds is not known.
 */
async function queuedCopyOf(queueId: string): Promise<LocalDraft | null | typeof UNANSWERED> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<typeof UNANSWERED>((resolve) => {
    timer = setTimeout(() => resolve(UNANSWERED), QUEUE_READ_MS);
  });
  try {
    const queued = await Promise.race([listQueued(), late]);
    if (queued === UNANSWERED) {
      console.error('[job-marking] the offline queue did not answer in time');
      return UNANSWERED;
    }
    const item = queued.find((entry) => entry.id === queueId);
    return item ? { payload: item.body as ConditionPayload, savedAt: item.createdAt } : null;
  } catch (err) {
    console.error('[job-marking] could not read the offline queue', err);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** The voucher's conditions have been read from the server in this session — reading them now if they have not. */
async function conditionsRead(qc: QueryClient, voucherId: string): Promise<boolean> {
  if (conditionsLoaded(qc, voucherId)) return true;
  try {
    await readConditionsFresh(qc, voucherId);
  } catch (err) {
    // No connection is the expected case (the note says so); anything else is logged.
    if (!isOfflineError(err)) console.error('[job-marking] could not load the stage', err);
    return false;
  }
  if (conditionsLoaded(qc, voucherId)) return true;
  // A save landed during that read, so its answer was not kept: wait for the re-read the landing started.
  await waitUntil(() => !conditionsOnTheWire(qc, voucherId), WAIT_MS);
  return conditionsLoaded(qc, voucherId);
}

/**
 * One go at a server copy read after this phone's last landed save: wait for
 * the re-read that landing started — while it is on the wire, not paused
 * offline (that may never settle) — else read the server directly. False =
 * a save landed during the direct read and voided it. Throws when the read fails.
 */
async function bringCurrent(qc: QueryClient, voucherId: string): Promise<boolean> {
  if (serverCopyCurrent(qc, voucherId)) return true;
  await waitUntil(() => !conditionsOnTheWire(qc, voucherId), WAIT_MS);
  if (serverCopyCurrent(qc, voucherId)) return true;
  await readConditionsFresh(qc, voucherId);
  return serverCopyCurrent(qc, voucherId);
}

/** The server copy in the cache is from after this phone's last landed save — waiting for, or making, that read. */
async function serverCopyReady(qc: QueryClient, voucherId: string): Promise<boolean> {
  try {
    // Twice at most: a voided direct read is followed by the landing's own re-read.
    return (await bringCurrent(qc, voucherId)) || (await bringCurrent(qc, voucherId));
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
  // Before anything on the phone is looked at: a phone draft does not stand in for a server copy never read.
  if (!(await conditionsRead(qc, voucherId))) return NOT_LOADED;
  await rereadDrafts(qc, voucherId);
  if (!hasPhoneDraft(qc, voucherId, sectionKey) && isInFlight(queueId)) {
    setLoose(qc, voucherId, sectionKey, true);
    if (!(await waitUntil(() => !isInFlight(queueId), WAIT_MS))) return NOT_SURE;
  }
  // These two reads also let a save that has just left the wire finish its
  // bookkeeping: it has reported its landing by the time the second returns.
  const queuedCopy = await queuedCopyOf(queueId);
  if (queuedCopy === UNANSWERED) return NOT_SURE;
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
  return (await serverCopyReady(qc, voucherId)) ? OPEN : NOT_SURE;
}
