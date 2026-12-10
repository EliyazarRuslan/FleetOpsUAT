'use client';

import { useCallback, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { isOfflineError, mobileApi, MobileApiError } from '@/lib/mobile/client';
import type { DetailingCard } from '@/lib/mobile/types';
import { jobMarkingEnabledInBrowserBundle } from '@/lib/jobMarking/flag';
import { jobFormKind, type JobFormKind, type JobVoucherRef } from '@/lib/jobMarking/jobVoucher';
import type { RentalLeg } from '@/lib/vehicleVouchers/rentalLegs';
import type { VehicleVoucherForm, VoucherTypeId } from '@/lib/vehicleVouchers/types';
import type { OpenLink } from '@/server/rentalVouchers/openLink';
import { buildInitialFormData, findVoucherTemplate, type PrefillOutcome } from '@/app/m/(app)/voucher-forms/_components/formHelpers';
import { jobFactsOf } from '../_components/condition/jobFacts';
import { normalizeVehiclePlate } from '@/lib/vehiclePlate';
import { cardForCarComingBack } from '../_components/condition/legStart';

export type JobVoucherState =
  | { kind: 'off' }
  | { kind: 'loading' }
  | { kind: 'none' }
  | { kind: 'ready'; voucher: JobVoucherRef }
  | { kind: 'unreachable' };

export interface UseJobVoucher {
  state: JobVoucherState;
  /** Find or create. Resolves with the voucher, or rejects with a message fit to show. */
  start: (voucherType: VoucherTypeId) => Promise<JobVoucherRef>;
  /** Find or create without showing anything — the ahead-of-time create (usePrepareJobVoucher). */
  prepare: (voucherType: VoucherTypeId) => Promise<JobVoucherRef>;
  starting: boolean;
  /** Plain-words reason the last start failed, or ''. */
  startError: string;
  /** The job's other recovery form is signed, so this one cannot be opened; null otherwise. */
  conflict: string | null;
  /** A rental Close leg: the Open voucher of its car, as the server found it; null otherwise (or not read yet). */
  link: OpenLink | null;
}

export interface JobVoucherOptions {
  /** The visit is filed — show the form the job really has (exchange when it has no breakdown form). */
  locked?: boolean;
  /** A rental job: the one leg (Open / Close) whose voucher this is. Ignored on any other job. */
  leg?: RentalLeg;
  /** A Close leg: the car coming back, as typed (an Open-Close trip, or a job with no vehicle number); absent = the job's vehicle. */
  plate?: string;
}

/** The server refused the switch: the other recovery form is already signed. */
const isFormConflict = (err: unknown): err is MobileApiError =>
  err instanceof MobileApiError && err.code === 'OTHER_FORM_SIGNED';

const OFFLINE_MESSAGE = 'Connect to start marking for this job. After that it works offline.';
const BUSY_MESSAGE = 'Someone else is starting this just now. Try again.';
const UNKNOWN_FORM_MESSAGE = 'This form is not available. Ask the office.';
const GENERIC_MESSAGE = 'Could not start marking. Try again.';

/**
 * One entry per job and kind of form: a voucher of one kind never answers for
 * the other. A rental leg has its own entries, one per plate its Close was
 * asked for ('' = the job's vehicle) — {@link jobVoucherLegKey} holds them all.
 */
export const jobVoucherQueryKey = (jobId: string, kind: JobFormKind, leg?: RentalLeg, plate = ''): readonly unknown[] =>
  kind === 'rental' && leg ? ['mobile-job-voucher', jobId, kind, leg, plate] : ['mobile-job-voucher', jobId, kind];

/** Every entry of one rental leg of a job, whatever plate it was asked for. */
export const jobVoucherLegKey = (jobId: string, leg: RentalLeg): readonly unknown[] => ['mobile-job-voucher', jobId, 'rental', leg];

/**
 * The refused switch (OTHER_FORM_SIGNED) per job and kind, kept in the query
 * cache — never fetched — so every instance on the page (the marking block,
 * the sign gates) sees it, not only the one that asked.
 */
const conflictQueryKey = (jobId: string, kind: JobFormKind): readonly unknown[] => ['mobile-job-voucher-conflict', jobId, kind];
const noConflict = (): string | null => null;

/**
 * GET 404: marking is off on the server, or the caller is not on this job.
 * Kept as a settled value (not an error) so it never retries or refetch-loops.
 */
export const NOT_FOR_CALLER = 'not-for-caller' as const;
export type VoucherLookup = JobVoucherRef | null | typeof NOT_FOR_CALLER;

/** A rental leg's answer: its voucher, and (a Close) the Open voucher its car would follow. */
export interface LegLookup {
  voucher: JobVoucherRef | null;
  link: OpenLink | null;
}
type CachedLookup = VoucherLookup | LegLookup;

const isLegLookup = (data: unknown): data is LegLookup => typeof data === 'object' && data !== null && 'link' in data;

/** The voucher in a cached answer of either shape (undefined = not read yet). */
export function voucherOfLookup(data: unknown): VoucherLookup | undefined {
  if (isLegLookup(data)) return data.voucher;
  return data as VoucherLookup | undefined;
}

const voucherUrl = (jobId: string) => `/api/mobile/assignments/${encodeURIComponent(jobId)}/voucher`;

/**
 * The job's voucher of one kind, as cached under {@link jobVoucherQueryKey}
 * (null = none yet; 404 = not for this caller). `locked`: a filed recovery
 * with no breakdown form shows the exchange form it was marked on.
 */
export async function fetchJobVoucherLookup(jobId: string, kind: JobFormKind, locked = false): Promise<VoucherLookup> {
  try {
    const res = await mobileApi.get<{ voucher: JobVoucherRef | null }>(`${voucherUrl(jobId)}?kind=${kind}`);
    if (res.voucher || kind !== 'breakdown' || !locked) return res.voucher;
    const fallback = await mobileApi.get<{ voucher: JobVoucherRef | null }>(`${voucherUrl(jobId)}?kind=exchange`);
    return fallback.voucher;
  } catch (err) {
    if (err instanceof MobileApiError && err.status === 404) return NOT_FOR_CALLER;
    throw err;
  }
}

/** One rental leg's voucher (and a Close's Open link), as cached under {@link jobVoucherQueryKey} with that leg. */
async function fetchLegLookup(jobId: string, leg: RentalLeg, plate: string): Promise<LegLookup | typeof NOT_FOR_CALLER> {
  const params = new URLSearchParams({ kind: 'rental', leg, ...(plate ? { plate } : {}) });
  try {
    const res = await mobileApi.get<{ voucher: JobVoucherRef | null; link?: OpenLink }>(`${voucherUrl(jobId)}?${params.toString()}`);
    return { voucher: res.voucher, link: res.link ?? null };
  } catch (err) {
    if (err instanceof MobileApiError && err.status === 404) return NOT_FOR_CALLER;
    throw err;
  }
}

function toRef(form: VehicleVoucherForm): JobVoucherRef {
  return { id: form.id, voucherNo: form.voucherNo, voucherType: form.voucherType, status: form.status };
}

/** Plain-words reason a start failed. Logs anything that is not an expected failure. */
function startFailure(err: unknown): string {
  if (isOfflineError(err)) return OFFLINE_MESSAGE;
  if (err instanceof MobileApiError) return err.code === 'BUSY' ? BUSY_MESSAGE : err.message;
  console.error('[job-voucher] start failed', err);
  return GENERIC_MESSAGE;
}

function stateOf(enabled: boolean, query: { data?: CachedLookup; isError: boolean; isPaused: boolean }): JobVoucherState {
  const voucher = voucherOfLookup(query.data);
  if (!enabled || voucher === NOT_FOR_CALLER) return { kind: 'off' };
  if (voucher) return { kind: 'ready', voucher };
  if (voucher === null) return { kind: 'none' };
  // Paused = the read failed with no connection and waits for one: nothing to show until then.
  return query.isError || query.isPaused ? { kind: 'unreachable' } : { kind: 'loading' };
}

/** The kind of form the job is marked on (asked of the server, and part of the cache key). */
const kindOf = (card: DetailingCard | null, outcome: PrefillOutcome | null): JobFormKind =>
  card ? jobFormKind(jobFactsOf(card, outcome?.code ?? null)) : 'exchange';

/** The leg a lookup is for — only a rental job has legs — and a Close's car coming back. */
function legOf(kind: JobFormKind, options: JobVoucherOptions): { leg: RentalLeg | undefined; plate: string } {
  const leg = kind === 'rental' ? options.leg : undefined;
  return { leg, plate: leg === 'close' ? normalizeVehiclePlate(options.plate ?? '') : '' };
}

/** A started voucher answers every lookup of its leg (whatever plate each was asked for), keeping each one's link. */
function storeStarted(queryClient: ReturnType<typeof useQueryClient>, startedKey: readonly unknown[], legKey: readonly unknown[] | null, ref: JobVoucherRef) {
  if (!legKey) {
    queryClient.setQueryData(startedKey, ref);
    return;
  }
  const withRef = (old: unknown): LegLookup => ({ voucher: ref, link: isLegLookup(old) ? old.link : null });
  queryClient.setQueryData(startedKey, withRef);
  queryClient.setQueriesData({ queryKey: legKey }, withRef);
}

/**
 * The job's voucher (marking is drawn on it), and the first-tap find-or-create.
 * `outcome` is the SRT's live Vehicle outcome pick: on a recovery it decides
 * between the exchange form and the Service Breakdown Form. On a rental job
 * `options.leg` picks the Open or the Close voucher; a Close also answers the
 * Open voucher its car follows (`link`).
 */
export function useJobVoucher(
  card: DetailingCard | null,
  ccrName: string,
  outcome: PrefillOutcome | null = null,
  options: JobVoucherOptions = {},
): UseJobVoucher {
  const queryClient = useQueryClient();
  const enabled = jobMarkingEnabledInBrowserBundle();
  const jobId = card?.id ?? '';
  const kind = kindOf(card, outcome);
  const { locked = false, leg: askedLeg, plate: typedPlate } = options;
  const { leg, plate } = legOf(kind, { leg: askedLeg, plate: typedPlate });
  const inFlight = useRef<Promise<JobVoucherRef> | null>(null);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState('');
  // Kept with the kind it was refused for (in the key): picking another outcome clears it.
  const refused = useQuery({ queryKey: conflictQueryKey(jobId, kind), queryFn: noConflict, enabled: false, staleTime: Infinity });

  const query = useQuery<CachedLookup>({
    queryKey: jobVoucherQueryKey(jobId, kind, leg, plate),
    enabled: enabled && !!card,
    queryFn: () => (leg ? fetchLegLookup(jobId, leg, plate) : fetchJobVoucherLookup(jobId, kind, locked)),
  });

  const run = useCallback(
    async (voucherType: VoucherTypeId): Promise<JobVoucherRef> => {
      const template = findVoucherTemplate(voucherType);
      if (!card || !template) throw new Error(UNKNOWN_FORM_MESSAGE);
      const runKind = kindOf(card, outcome);
      const target = legOf(runKind, { leg: askedLeg, plate: typedPlate });
      // An Open-Close trip's Close is about the car coming back, not the job's car.
      const subject = target.plate ? cardForCarComingBack(card, target.plate) : card;
      const res = await mobileApi.post<{ voucher: VehicleVoucherForm; created: boolean }>(voucherUrl(card.id), {
        voucherType: template.id,
        ...(subject.vehicleNumber ? { vehicleNumber: subject.vehicleNumber } : {}),
        ...(card.company ? { company: card.company } : {}),
        formData: buildInitialFormData(template, subject, ccrName, new Date(), outcome ?? undefined),
      }).catch((err: unknown) => {
        if (isFormConflict(err)) queryClient.setQueryData(conflictQueryKey(card.id, runKind), err.message);
        throw err;
      });
      const ref = toRef(res.voucher);
      const startedKey = jobVoucherQueryKey(card.id, runKind, target.leg, target.plate);
      const legKey = target.leg ? jobVoucherLegKey(card.id, target.leg) : null;
      // A read asked before the voucher existed must not answer "none" over it.
      await queryClient.cancelQueries({ queryKey: legKey ?? startedKey });
      storeStarted(queryClient, startedKey, legKey, ref);
      // Opening one recovery form voided the other's draft: its cached answer is old.
      await queryClient.invalidateQueries({
        queryKey: ['mobile-job-voucher', card.id],
        predicate: (q) => q.queryKey[2] !== runKind,
      });
      return ref;
    },
    [card, ccrName, queryClient, outcome, askedLeg, typedPlate],
  );

  const start = useCallback(
    (voucherType: VoucherTypeId): Promise<JobVoucherRef> => {
      if (inFlight.current) return inFlight.current;
      setStartError('');
      setStarting(true);
      const attempt = run(voucherType)
        .catch((err: unknown) => {
          const message = err instanceof Error && err.message === UNKNOWN_FORM_MESSAGE ? UNKNOWN_FORM_MESSAGE : startFailure(err);
          setStartError(message);
          throw new Error(message, { cause: err });
        })
        .finally(() => {
          inFlight.current = null;
          setStarting(false);
        });
      inFlight.current = attempt;
      return attempt;
    },
    [run],
  );

  /** Quiet find-or-create (no starting / error state), sharing the tap's in-flight attempt. */
  const prepare = useCallback(
    (voucherType: VoucherTypeId): Promise<JobVoucherRef> => {
      if (inFlight.current) return inFlight.current;
      const attempt = run(voucherType).finally(() => {
        inFlight.current = null;
      });
      inFlight.current = attempt;
      return attempt;
    },
    [run],
  );

  const conflict = refused.data ?? null;
  const link = isLegLookup(query.data) ? query.data.link : null;
  return { state: stateOf(enabled, query), start, prepare, starting, startError, conflict, link };
}
