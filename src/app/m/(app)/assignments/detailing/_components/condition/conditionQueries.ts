// The voucher-condition queries as the job block drives them. The block's
// hook (useVoucherConditions) owns the reads; these keep its cache honest
// around a marking sheet that mounts and unmounts: re-read after a session,
// and know when the conditions in the cache are older than what this phone
// has put on the server.
import type { QueryClient } from '@tanstack/react-query';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { isInFlight } from '@/lib/offline/queue';
import { conditionQueueId } from '@/lib/offline/vehicleCondition';
import type { ConditionsSection, LocalDraft, PrefillSection } from '@/app/m/(app)/voucher-forms/_components/condition/conditionApi';
import { conditionsQueryKey, draftsQueryPrefix, prefillQueryKey } from '@/app/m/(app)/voucher-forms/_components/condition/useVoucherConditions';

/** The server moving on (`serverMovedOn`): how often it has, and how many conditions reads had arrived the last time. */
interface Landed {
  landings: number;
  reads: number;
}
const landedKey = (voucherId: string) => ['job-marking-landed', voucherId] as const;

const landingsOf = (qc: QueryClient, voucherId: string): number => qc.getQueryData<Landed>(landedKey(voucherId))?.landings ?? 0;

/** A stage whose latest save lost its phone draft while it was still on the wire (see `stageSaved`). */
const looseKey = (voucherId: string, sectionKey: string) => ['job-marking-loose', voucherId, sectionKey] as const;

const readsSoFar = (qc: QueryClient, voucherId: string): number =>
  qc.getQueryState(conditionsQueryKey(voucherId))?.dataUpdateCount ?? 0;

/** Re-read the voucher's conditions and phone drafts, so the chips, the buttons and the next sheet catch up. */
export function refreshStages(qc: QueryClient, voucherId: string): void {
  for (const queryKey of [conditionsQueryKey(voucherId), draftsQueryPrefix(voucherId)]) {
    qc.invalidateQueries({ queryKey }).catch((err: unknown) => console.error('[job-marking] could not refresh the stages', err));
  }
}

/** The part of the drafts read (useVoucherConditions) this module looks at. */
interface DraftsRead {
  drafts?: readonly (readonly [string, LocalDraft])[];
}

/** A stage's phone draft as the block's hook last read it, or null. */
export function phoneDraftInCache(qc: QueryClient, voucherId: string, sectionKey: string): LocalDraft | null {
  const reads = qc.getQueriesData<DraftsRead>({ queryKey: draftsQueryPrefix(voucherId) });
  return reads.flatMap(([, read]) => read?.drafts ?? []).find(([key]) => key === sectionKey)?.[1] ?? null;
}

/** Re-read the phone drafts only (no network). Resolves once they are read. */
export async function rereadDrafts(qc: QueryClient, voucherId: string): Promise<void> {
  try {
    await qc.refetchQueries({ queryKey: draftsQueryPrefix(voucherId) });
  } catch (err) {
    console.error('[job-marking] could not re-read the phone drafts', err);
  }
}

/**
 * The server now holds something no conditions read so far shows — a save
 * from this phone landed, or the server refused one over a record this phone
 * has not seen. A read begun before this is dropped (it cannot pass for one
 * made after), and the stages are read again.
 */
export function serverMovedOn(qc: QueryClient, voucherId: string): void {
  const queryKey = conditionsQueryKey(voucherId);
  qc.cancelQueries({ queryKey }).catch((err: unknown) => console.error('[job-marking] could not drop a stale conditions read', err));
  qc.setQueryData<Landed>(landedKey(voucherId), { landings: landingsOf(qc, voucherId) + 1, reads: readsSoFar(qc, voucherId) });
  refreshStages(qc, voucherId);
}

/**
 * A save of this stage reached the server (the marking card reports it). If
 * another save of the stage is still on the wire, this landing has just
 * removed that save's phone draft — the stage is "loose" until the sheet
 * next settles it (`settleStage`).
 */
export function stageSaved(qc: QueryClient, voucherId: string, sectionKey: string): void {
  serverMovedOn(qc, voucherId);
  if (isInFlight(conditionQueueId(voucherId, sectionKey))) setLoose(qc, voucherId, sectionKey, true);
}

export function setLoose(qc: QueryClient, voucherId: string, sectionKey: string, loose: boolean): void {
  qc.setQueryData(looseKey(voucherId, sectionKey), loose);
}

export function isLoose(qc: QueryClient, voucherId: string, sectionKey: string): boolean {
  return qc.getQueryData<boolean>(looseKey(voucherId, sectionKey)) === true;
}

/** True when the conditions in the cache were read after the server last moved on (`serverMovedOn`). */
export function serverCopyCurrent(qc: QueryClient, voucherId: string): boolean {
  const landed = qc.getQueryData<Landed>(landedKey(voucherId));
  return landed === undefined || readsSoFar(qc, voucherId) > landed.reads;
}

/** True when the voucher's conditions have been read from the server in this app session (they are never kept across a reload). */
export function conditionsLoaded(qc: QueryClient, voucherId: string): boolean {
  return qc.getQueryData(conditionsQueryKey(voucherId)) !== undefined;
}

/**
 * One of a voucher's per-section lists, read straight from the server — the
 * API client's own timeout bounds it, where joining the query's fetch could
 * wait on one paused offline. 404 (endpoint off) is "none"; any other failure throws.
 */
async function getSections<T>(url: string): Promise<T[]> {
  try {
    return (await mobileApi.get<{ sections: T[] }>(url)).sections;
  } catch (err) {
    if (err instanceof MobileApiError && err.status === 404) return [];
    throw err;
  }
}

/**
 * The voucher's conditions, read straight from the server and stored on the
 * key the block's hook reads — unless the server moved on while the read was
 * on the wire. Its answer may then predate that save: it is returned to the
 * caller but not stored, so it never passes for a copy read after the
 * landing, and the re-read the landing started is left to finish.
 */
export async function readConditionsFresh(qc: QueryClient, voucherId: string): Promise<ConditionsSection[]> {
  const queryKey = conditionsQueryKey(voucherId);
  const landings = landingsOf(qc, voucherId);
  const sections = await getSections<ConditionsSection>(`/api/mobile/voucher-forms/${voucherId}/conditions`);
  if (landingsOf(qc, voucherId) !== landings) return sections;
  await qc.cancelQueries({ queryKey });
  // Checked again: nothing may come between this check and the store.
  if (landingsOf(qc, voucherId) === landings) qc.setQueryData(queryKey, sections);
  return sections;
}

/** The voucher's prefill, read straight from the server and stored on the key the block's hook reads. */
export async function readPrefillFresh(qc: QueryClient, voucherId: string): Promise<PrefillSection[]> {
  const queryKey = prefillQueryKey(voucherId);
  const sections = await getSections<PrefillSection>(`/api/mobile/voucher-forms/${voucherId}/prefill`);
  await qc.cancelQueries({ queryKey });
  qc.setQueryData(queryKey, sections);
  return sections;
}
