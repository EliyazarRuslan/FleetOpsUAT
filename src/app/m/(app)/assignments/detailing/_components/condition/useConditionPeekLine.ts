'use client';

import { useCallback, useSyncExternalStore } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { jobMarkingEnabledInBrowserBundle } from '@/lib/jobMarking/flag';
import { currentStageKey, jobFormKind, jobStages, type JobVoucherRef } from '@/lib/jobMarking/jobVoucher';
import type { DetailingCard } from '@/lib/mobile/types';
import type { ConditionsSection } from '@/app/m/(app)/voucher-forms/_components/condition/conditionApi';
import { conditionsQueryKey } from '@/app/m/(app)/voucher-forms/_components/condition/useVoucherConditions';
import { jobVoucherQueryKey } from '../../_lib/useJobVoucher';
import { phoneDraftInCache } from './conditionQueries';
import { stageSummary } from './jobConditionSummary';
import { jobFactsOf } from './jobFacts';

const NOTHING = (): null => null;

/** One stage's chip line, from what the block's hooks have in the cache. */
function cachedLine(qc: QueryClient, voucherId: string, sectionKey: string): string {
  const queryKey = conditionsQueryKey(voucherId);
  const section = qc.getQueryData<ConditionsSection[]>(queryKey)?.find((s) => s.sectionKey === sectionKey) ?? null;
  const unreadable = qc.getQueryState(queryKey)?.status === 'error';
  return stageSummary(section, phoneDraftInCache(qc, voucherId, sectionKey), unreadable).line;
}

function peekLine(qc: QueryClient, card: DetailingCard): string | null {
  const facts = jobFactsOf(card);
  const kind = jobFormKind(facts);
  const voucher = qc.getQueryData<JobVoucherRef | string | null>(jobVoucherQueryKey(card.id, kind));
  // Not read yet, or not for this caller (the voucher hook keeps that as a marker string): no line.
  if (voucher === undefined || typeof voucher === 'string') return null;
  const stages = jobStages(kind, facts);
  const sectionKey = currentStageKey(stages, facts) ?? stages[0]?.sectionKey;
  if (!sectionKey) return null;
  return `Vehicle condition · ${voucher ? cachedLine(qc, String(voucher.id), sectionKey) : stageSummary(null).line}`;
}

/**
 * The line under the closed Vehicle header: "Vehicle condition · <the current
 * stage's state>", or null (flag off, not on the job, nothing read yet).
 *
 * The Vehicle condition block sits inside that section and stays mounted
 * while it is closed; this only reads what the block's hooks already hold in
 * the query cache — no request and no query observer of its own.
 */
export function useConditionPeekLine(card: DetailingCard | null): string | null {
  const qc = useQueryClient();
  const enabled = jobMarkingEnabledInBrowserBundle();
  const subscribe = useCallback((onChange: () => void) => qc.getQueryCache().subscribe(onChange), [qc]);
  return useSyncExternalStore(subscribe, () => (enabled && card ? peekLine(qc, card) : null), NOTHING);
}
