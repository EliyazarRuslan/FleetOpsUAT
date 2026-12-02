'use client';

import { useState, type Dispatch, type SetStateAction } from 'react';
import type { QueryClient } from '@tanstack/react-query';
import type { MobileWorkshopPair } from '@/lib/mobile/types';
import { loadDetailingCard, markJobCardsChanged } from './loadDetailingCard';
import { patchCurrentPair } from './visitPairs';
import type { ReplacementCardFields } from './useReplacementChecks';
import { BACK_TO_BACK_NEEDS_SIGNAL } from '@/lib/backToBack/copy';
import { backToBackScope } from '@/lib/backToBack/scope';
import type { DetailingCard } from '@/lib/mobile/types';
import type { VehicleOutcomeCode } from '@/lib/recoveries/vehicleOutcome';
import type { BackToBackChoice } from '../_components/mileage/DashboardCheckSheet';
import type { BackToBackDone } from '../_components/backToBack/BackToBackDoneNotice';
import type { BackToBackConfirmed } from '../_components/backToBack/backToBackApi';

/**
 * Back-To-Back is offered on this card: the server says the table exists
 * (`backToBackEnabled`) and the shared scope rule allows it (the API checks it
 * again). Absent fields (older cached card) → not offered.
 */
export function backToBackOffered(card: DetailingCard | null, vehicleOutcome: VehicleOutcomeCode | null): boolean {
  if (!card || card.backToBackEnabled !== true) return false;
  return backToBackScope(card, { hasOpenBackToBack: card.hasOpenBackToBack === true, vehicleOutcome }).allowed;
}

/** The RETURN sheet's third choice: offered or not, and disabled with "Back-To-Back needs signal" offline. */
export function backToBackChoice(offered: boolean, online: boolean, onChoose: () => void): BackToBackChoice | null {
  if (!offered) return null;
  return { disabledReason: online ? null : BACK_TO_BACK_NEEDS_SIGNAL, onChoose };
}

interface UseBackToBackArgs {
  /** The job card with the page's live visits. */
  card: DetailingCard | null;
  vehicleOutcome: VehicleOutcomeCode | null;
  online: boolean;
}

/** The job page's Back-To-Back: the choice on the RETURN sheet, its own sheet, and what was done. */
export function useBackToBack({ card, vehicleOutcome, online }: UseBackToBackArgs) {
  const [isOpen, setIsOpen] = useState(false);
  const [done, setDone] = useState<BackToBackDone | null>(null);
  const offered = done === null && backToBackOffered(card, vehicleOutcome);
  return {
    choice: backToBackChoice(offered, online, () => setIsOpen(true)),
    isOpen,
    close: () => setIsOpen(false),
    done,
    /** The confirm went through: close the sheet and remember B for "Now check Vehicle B". */
    confirmed: (r: BackToBackConfirmed & { plate: string }) => {
      setIsOpen(false);
      setDone({ bJobId: r.bJobId, plate: r.plate });
    },
  };
}

export interface BackToBackConfirmedDeps {
  /** Drop the held Return (useReplacementChecks.abandonHeld) — never run it. */
  abandonHeld: () => void;
  confirmed: (r: BackToBackConfirmed & { plate: string }) => void;
  setVisitReturned: Dispatch<SetStateAction<boolean | null>>;
  setWorkshopPairs: Dispatch<SetStateAction<MobileWorkshopPair[]>>;
  setReplacementCard: Dispatch<SetStateAction<ReplacementCardFields>>;
  setJobCard: Dispatch<SetStateAction<DetailingCard | null>>;
  queryClient: QueryClient;
  assignmentId: string;
}

/**
 * A Back-To-Back confirm went through. The server already stamped this
 * visit's Return (R handed over, A kept with the customer), so the held Return
 * press is dropped and /return is never called (progress ruling a). The page
 * mirrors the stamp, then reads the card again — it now names B's job.
 */
export function applyBackToBackConfirmed(result: BackToBackConfirmed & { plate: string }, d: BackToBackConfirmedDeps): void {
  d.abandonHeld();
  d.confirmed(result);
  d.setVisitReturned(true);
  d.setWorkshopPairs((prev) => {
    const r = patchCurrentPair(prev, () => ({ returned: true, replacementKept: true }));
    return r.idx < 0 ? prev : r.pairs;
  });
  d.setReplacementCard((prev) => ({ ...prev, replacementKeptThisVisit: true }));
  d.setJobCard((prev) => prev && { ...prev, backToBackBJobId: result.bJobId, backToBackRole: 'source', hasOpenBackToBack: true });
  markJobCardsChanged(d.queryClient, d.assignmentId);
  void loadDetailingCard(d.queryClient, d.assignmentId)
    .then(({ card }) => {
      if (card) d.setJobCard(card);
    })
    .catch((err: unknown) => console.error('[back-to-back] could not read the job again', err));
}
