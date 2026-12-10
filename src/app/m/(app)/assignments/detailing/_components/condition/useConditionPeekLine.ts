'use client';

import { useCallback, useSyncExternalStore } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { jobMarkingEnabledInBrowserBundle } from '@/lib/jobMarking/flag';
import { currentStageKey, jobFormKind, jobStages, stageVoucherLeg, visitRentalLegs, type JobFacts, type JobFormKind, type JobStage } from '@/lib/jobMarking/jobVoucher';
import type { DetailingCard } from '@/lib/mobile/types';
import type { ConditionsSection } from '@/app/m/(app)/voucher-forms/_components/condition/conditionApi';
import { conditionsQueryKey } from '@/app/m/(app)/voucher-forms/_components/condition/useVoucherConditions';
import { jobVoucherLegKey, jobVoucherQueryKey, voucherOfLookup, type VoucherLookup } from '../../_lib/useJobVoucher';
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

/**
 * The stage the line is about, and the voucher the blocks cached for it: on a
 * rental visit, the voucher of that stage's leg (any plate its Close was asked for).
 */
function peekTarget(qc: QueryClient, card: DetailingCard, facts: JobFacts, kind: JobFormKind): { sectionKey: string | undefined; voucher: VoucherLookup | undefined } {
  const stages: JobStage[] = jobStages(kind, facts);
  const now = currentStageKey(stages, facts) ?? stages[0]?.sectionKey;
  const legs = kind === 'rental' ? visitRentalLegs(facts) : [];
  if (legs.length === 0) return { sectionKey: now, voucher: voucherOfLookup(qc.getQueryData(jobVoucherQueryKey(card.id, kind))) };
  const nowLeg = now ? stageVoucherLeg(now) : null;
  const leg = nowLeg && legs.includes(nowLeg) ? nowLeg : legs[0];
  const cached = qc.getQueriesData({ queryKey: jobVoucherLegKey(card.id, leg) }).find(([, data]) => data !== undefined)?.[1];
  return { sectionKey: stages.find((s) => stageVoucherLeg(s.sectionKey) === leg)?.sectionKey, voucher: voucherOfLookup(cached) };
}

function peekLine(qc: QueryClient, card: DetailingCard): string | null {
  const facts = jobFactsOf(card);
  const kind = jobFormKind(facts);
  const { sectionKey, voucher } = peekTarget(qc, card, facts, kind);
  // Not read yet, or not for this caller (the voucher hook keeps that as a marker string): no line.
  if (voucher === undefined || typeof voucher === 'string') return null;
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
