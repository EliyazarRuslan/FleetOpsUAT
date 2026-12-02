'use client';

import { useCallback, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { isOfflineError, mobileApi, MobileApiError } from '@/lib/mobile/client';
import type { DetailingCard } from '@/lib/mobile/types';
import { jobMarkingEnabledInBrowserBundle } from '@/lib/jobMarking/flag';
import { jobFormKind, type JobFormKind, type JobVoucherRef } from '@/lib/jobMarking/jobVoucher';
import type { VehicleVoucherForm, VoucherTypeId } from '@/lib/vehicleVouchers/types';
import { buildInitialFormData, findVoucherTemplate, type PrefillOutcome } from '@/app/m/(app)/voucher-forms/_components/formHelpers';
import { jobFactsOf } from '../_components/condition/jobFacts';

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
}

/** The server refused the switch: the other recovery form is already signed. */
const isFormConflict = (err: unknown): err is MobileApiError =>
  err instanceof MobileApiError && err.code === 'OTHER_FORM_SIGNED';

const OFFLINE_MESSAGE = 'Connect to start marking for this job. After that it works offline.';
const BUSY_MESSAGE = 'Someone else is starting this just now. Try again.';
const UNKNOWN_FORM_MESSAGE = 'This form is not available. Ask the office.';
const GENERIC_MESSAGE = 'Could not start marking. Try again.';

/** One entry per job and kind of form: a voucher of one kind never answers for the other. */
export const jobVoucherQueryKey = (jobId: string, kind: JobFormKind): readonly unknown[] => ['mobile-job-voucher', jobId, kind];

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

function stateOf(enabled: boolean, query: { data?: VoucherLookup; isError: boolean; isPaused: boolean }): JobVoucherState {
  if (!enabled || query.data === NOT_FOR_CALLER) return { kind: 'off' };
  if (query.data) return { kind: 'ready', voucher: query.data };
  if (query.data === null) return { kind: 'none' };
  // Paused = the read failed with no connection and waits for one: nothing to show until then.
  return query.isError || query.isPaused ? { kind: 'unreachable' } : { kind: 'loading' };
}

/** The kind of form the job is marked on (asked of the server, and part of the cache key). */
const kindOf = (card: DetailingCard | null, outcome: PrefillOutcome | null): JobFormKind =>
  card ? jobFormKind(jobFactsOf(card, outcome?.code ?? null)) : 'exchange';

/**
 * The job's voucher (marking is drawn on it), and the first-tap find-or-create.
 * `outcome` is the SRT's live Vehicle outcome pick: on a recovery it decides
 * between the exchange form and the Service Breakdown Form.
 */
export function useJobVoucher(
  card: DetailingCard | null,
  ccrName: string,
  outcome: PrefillOutcome | null = null,
  /** `locked`: the visit is filed — show the form the job really has (exchange when it has no breakdown form). */
  options: { locked?: boolean } = {},
): UseJobVoucher {
  const queryClient = useQueryClient();
  const enabled = jobMarkingEnabledInBrowserBundle();
  const jobId = card?.id ?? '';
  const kind = kindOf(card, outcome);
  const inFlight = useRef<Promise<JobVoucherRef> | null>(null);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState('');
  // Kept with the kind it was refused for (in the key): picking another outcome clears it.
  const refused = useQuery({ queryKey: conflictQueryKey(jobId, kind), queryFn: noConflict, enabled: false, staleTime: Infinity });

  const query = useQuery({
    queryKey: jobVoucherQueryKey(jobId, kind),
    enabled: enabled && !!card,
    queryFn: () => fetchJobVoucherLookup(jobId, kind, options.locked === true),
  });

  const run = useCallback(
    async (voucherType: VoucherTypeId): Promise<JobVoucherRef> => {
      const template = findVoucherTemplate(voucherType);
      if (!card || !template) throw new Error(UNKNOWN_FORM_MESSAGE);
      const runKind = kindOf(card, outcome);
      const res = await mobileApi.post<{ voucher: VehicleVoucherForm; created: boolean }>(voucherUrl(card.id), {
        voucherType: template.id,
        ...(card.vehicleNumber ? { vehicleNumber: card.vehicleNumber } : {}),
        ...(card.company ? { company: card.company } : {}),
        formData: buildInitialFormData(template, card, ccrName, new Date(), outcome ?? undefined),
      }).catch((err: unknown) => {
        if (isFormConflict(err)) queryClient.setQueryData(conflictQueryKey(card.id, runKind), err.message);
        throw err;
      });
      const ref = toRef(res.voucher);
      const startedKey = jobVoucherQueryKey(card.id, runKind);
      // A read asked before the voucher existed must not answer "none" over it.
      await queryClient.cancelQueries({ queryKey: startedKey });
      queryClient.setQueryData(startedKey, ref);
      // Opening one recovery form voided the other's draft: its cached answer is old.
      await queryClient.invalidateQueries({
        queryKey: ['mobile-job-voucher', card.id],
        predicate: (q) => q.queryKey[2] !== runKind,
      });
      return ref;
    },
    [card, ccrName, queryClient, outcome],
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
  return { state: stateOf(enabled, query), start, prepare, starting, startError, conflict };
}
