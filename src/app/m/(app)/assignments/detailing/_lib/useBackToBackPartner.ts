'use client';

// The Back-To-Back B job's voucher as R's job page needs it (progress ruling b):
// its id (the "Now check Vehicle B" link) and whether its Customer car · In is
// signed (R's Submit waits for it). Same queries and cache keys as B's own job
// page — the voucher lookup and the conditions read — so nothing is fetched twice.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { B_JOB_STAGE_KEY } from '@/lib/backToBack/signRules';
import type { StageSignState } from '@/lib/jobMarking/signGates';
import type { QueuedItem } from '@/lib/offline/queue';
import { useVoucherConditions } from '@/app/m/(app)/voucher-forms/_components/condition/useVoucherConditions';
import { findVoucherTemplate } from '@/app/m/(app)/voucher-forms/_components/formHelpers';
import { conditionsLoaded } from '../_components/condition/conditionQueries';
import { queuedSignedSections, stageSignStates } from './signGateState';
import { fetchJobVoucherLookup, jobVoucherQueryKey, NOT_FOR_CALLER } from './useJobVoucher';

export type BJobVoucherStatus = 'off' | 'loading' | 'none' | 'ready' | 'unreachable';

export interface BJobVoucher {
  status: BJobVoucherStatus;
  voucherId: number | null;
  voucherType: string | null;
}

/** The B job's exchange voucher (read only — never created from R's page). */
export function useBJobVoucher(bJobId: string | null, enabled: boolean): BJobVoucher {
  const jobId = bJobId ?? '';
  const query = useQuery({
    queryKey: jobVoucherQueryKey(jobId, 'exchange'),
    enabled: enabled && jobId !== '',
    queryFn: () => fetchJobVoucherLookup(jobId, 'exchange'),
  });
  const none: BJobVoucher = { status: 'none', voucherId: null, voucherType: null };
  if (!enabled || !jobId || query.data === NOT_FOR_CALLER) return { ...none, status: 'off' };
  if (query.data) return { status: 'ready', voucherId: query.data.id, voucherType: query.data.voucherType };
  if (query.data === null) return none;
  return { ...none, status: query.isError || query.isPaused ? 'unreachable' : 'loading' };
}

export interface BackToBackPartner {
  /** The B job's Customer car · In: signed, unsigned (or no voucher yet), or unknown (not read). */
  bStage: StageSignState;
  voucherId: number | null;
}

/** Turn what was read into the stage's sign state. */
function stageOf(
  voucher: BJobVoucher,
  reads: { loaded: boolean; error: boolean; sections: Parameters<typeof stageSignStates>[1]['sections']; queued: ReadonlySet<string> },
): StageSignState {
  if (voucher.status === 'none') return 'unsigned';
  if (voucher.status !== 'ready') return 'unknown';
  return stageSignStates([B_JOB_STAGE_KEY], reads)[B_JOB_STAGE_KEY] ?? 'unknown';
}

/**
 * R's job page: the B job's Customer car · In. `enabled` = the gates are on
 * and this job has a B job. Off → 'signed' (nothing to wait for).
 */
export function useBackToBackPartner(bJobId: string | null, enabled: boolean, items: readonly QueuedItem[]): BackToBackPartner {
  const qc = useQueryClient();
  const on = enabled && Boolean(bJobId);
  const voucher = useBJobVoucher(bJobId, on);
  const template = voucher.voucherType ? findVoucherTemplate(voucher.voucherType) : null;
  const id = voucher.voucherId != null ? String(voucher.voucherId) : '';
  const data = useVoucherConditions(id, template);
  if (!on) return { bStage: 'signed', voucherId: null };
  const queued = voucher.voucherId != null ? queuedSignedSections(items, voucher.voucherId, template) : new Set<string>();
  const loaded = id !== '' && conditionsLoaded(qc, id);
  const bStage = stageOf(voucher, { loaded, error: data.error, sections: data.conditions, queued });
  return { bStage, voucherId: voucher.voucherId };
}
