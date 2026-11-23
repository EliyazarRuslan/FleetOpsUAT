'use client';

import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { jobMarkingEnabledInBrowserBundle } from '@/lib/jobMarking/flag';
import { exchangeStageKey, jobFormKind, jobHasReplacement, type JobStage, type JobVoucherRef } from '@/lib/jobMarking/jobVoucher';
import type { DetailingCard } from '@/lib/mobile/types';
import type { ConditionsSection } from '@/app/m/(app)/voucher-forms/_components/condition/conditionApi';
import { conditionsQueryKey } from '@/app/m/(app)/voucher-forms/_components/condition/useVoucherConditions';
import { markedReading, type MarkedReading, type StageReading } from '../../_lib/markedReading';
import { jobVoucherQueryKey } from '../../_lib/useJobVoucher';
import { phoneDraftInCache } from './conditionQueries';
import { jobFactsOf } from './jobFacts';

export interface MarkedReadings {
  /** The customer vehicle's reading from this visit's marking, or null. */
  customer: MarkedReading | null;
  /** The replacement vehicle's, or null. */
  replacement: MarkedReading | null;
}

interface VisitMoment {
  /** The job is at the return moment (Ready To Return): the return stages are the ones being marked. */
  atReturn: boolean;
  /** When the caller's current visit started (ISO); null / absent when not known. */
  visitStartedAt?: string | null;
}

const NONE: MarkedReadings = { customer: null, replacement: null };
const NONE_KEY = JSON.stringify(NONE);

/** One stage's readings as this phone last had them: its unsynced draft, else the server's copy. */
function stageReading(qc: QueryClient, voucherId: string, sectionKey: string): StageReading | null {
  const saved =
    phoneDraftInCache(qc, voucherId, sectionKey)?.payload ??
    qc.getQueryData<ConditionsSection[]>(conditionsQueryKey(voucherId))?.find((s) => s.sectionKey === sectionKey)?.condition;
  if (!saved) return null;
  return {
    odometerKm: saved.odometerKm ?? null,
    energy: saved.energy ?? null,
    fuelEighths: saved.fuelEighths ?? null,
    batteryPct: saved.batteryPct ?? null,
    capturedAt: saved.capturedAt ?? null,
  };
}

function readingsKey(qc: QueryClient, card: DetailingCard, moment: VisitMoment): string {
  const facts = jobFactsOf(card);
  // A rental job's stages are its rental legs, which take no dashboard check.
  if (jobFormKind(facts) !== 'exchange') return NONE_KEY;
  const voucher = qc.getQueryData<JobVoucherRef | string | null>(jobVoucherQueryKey(card.id, 'exchange'));
  if (!voucher || typeof voucher === 'string') return NONE_KEY;
  const at: JobStage['moment'] = moment.atReturn ? 'return' : 'collection';
  const of = (vehicle: 'customer' | 'replacement') =>
    markedReading(stageReading(qc, String(voucher.id), exchangeStageKey(vehicle, at)), moment.visitStartedAt, Date.now());
  return JSON.stringify({ customer: of('customer'), replacement: jobHasReplacement(facts) ? of('replacement') : null } satisfies MarkedReadings);
}

/**
 * The mileage and fuel this visit's marking already holds for each vehicle —
 * what lets Collected / Delivered / Completed Job go through without asking
 * for a dashboard check of a vehicle that has just been marked.
 *
 * Like the peek line, this only reads what the Vehicle condition block's hooks
 * hold in the query cache: no request and no query observer of its own.
 */
export function useMarkedReadings(card: DetailingCard | null, moment: VisitMoment): MarkedReadings {
  const qc = useQueryClient();
  const enabled = jobMarkingEnabledInBrowserBundle();
  const subscribe = useCallback((onChange: () => void) => qc.getQueryCache().subscribe(onChange), [qc]);
  // A string, so the snapshot is the same value while nothing has changed.
  const key = useSyncExternalStore(subscribe, () => (enabled && card ? readingsKey(qc, card, moment) : NONE_KEY), () => NONE_KEY);
  return useMemo(() => JSON.parse(key) as MarkedReadings, [key]);
}
