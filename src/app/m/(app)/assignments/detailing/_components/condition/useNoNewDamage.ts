'use client';

import { useRef, useState } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { JobVoucherRef } from '@/lib/jobMarking/jobVoucher';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { getStableClientId } from '@/lib/offline/clientId';
import { loadConditionDraft, saveConditionOrQueue, type ConditionSaveResult } from '@/lib/offline/vehicleCondition';
import type { ConditionsSection, PrefillSection } from '@/app/m/(app)/voucher-forms/_components/condition/conditionApi';
import { conditionClientIdScope } from '@/app/m/(app)/voucher-forms/_components/condition/conditionScope';
import { saveReadingsConfirm } from '@/app/m/(app)/voucher-forms/_components/condition/readingsConfirm';
import { prefillQueryKey } from '@/app/m/(app)/voucher-forms/_components/condition/useVoucherConditions';
import { noNewDamagePayload, readingsOf } from './noNewDamage';

// The keys useVoucherConditions reads, so the block's own hook sees what is loaded and saved here.
const conditionsQueryKey = (voucherId: string) => ['mobile-voucher-conditions', voucherId] as const;
const draftsQueryPrefix = (voucherId: string) => ['mobile-voucher-condition-drafts', voucherId] as const;

/** What a press came to: a save result, or "open the sheet instead" (nothing saved). */
type Outcome = ConditionSaveResult['status'] | 'open';

export interface NoNewDamageNote {
  text: string;
  /** Saved or queued is announced politely; a refusal is an alert. */
  role: 'status' | 'alert';
  /** Reached the office, or still only on this phone. */
  tone: 'success' | 'warning' | 'neutral';
}

const NOTES: Partial<Record<Outcome, NoNewDamageNote>> = {
  saved: { text: 'Saved — no new damage.', role: 'status', tone: 'success' },
  queued: { text: 'Saved on this phone — it sends when you are back online.', role: 'status', tone: 'warning' },
  locked: { text: 'This stage is already signed.', role: 'alert', tone: 'neutral' },
};

/** A voucher's per-section list. 404 (endpoint off) is "none"; any other failure throws. */
async function getSections<T>(url: string): Promise<T[]> {
  try {
    return (await mobileApi.get<{ sections: T[] }>(url)).sections;
  } catch (err) {
    if (err instanceof MobileApiError && err.status === 404) return [];
    throw err;
  }
}

/** Fresh from the server; when that fails (offline), what the phone already holds; else throws. */
async function freshOrCached<T>(qc: QueryClient, queryKey: readonly unknown[], url: string): Promise<T[]> {
  try {
    return await qc.fetchQuery({ queryKey, queryFn: () => getSections<T>(url), staleTime: 0, retry: false });
  } catch (err) {
    const cached = qc.getQueryData<T[]>(queryKey);
    if (cached) return cached;
    throw err;
  }
}

async function loadStage(qc: QueryClient, voucherId: string, sectionKey: string) {
  const base = `/api/mobile/voucher-forms/${voucherId}`;
  const [sections, prefills] = await Promise.all([
    freshOrCached<ConditionsSection>(qc, conditionsQueryKey(voucherId), `${base}/conditions`),
    freshOrCached<PrefillSection>(qc, prefillQueryKey(voucherId), `${base}/prefill`),
  ]);
  return {
    section: sections.find((s) => s.sectionKey === sectionKey) ?? null,
    prefill: prefills.find((s) => s.sectionKey === sectionKey) ?? null,
  };
}

/**
 * Records "nothing new" for one stage of a draft voucher — or says to open the
 * sheet instead. A stage that already has a condition, a phone draft or a
 * signature is never written.
 */
async function record(qc: QueryClient, voucher: JobVoucherRef, sectionKey: string): Promise<Outcome> {
  if (voucher.status !== 'DRAFT') return 'open';
  const voucherId = String(voucher.id);
  const stage = await loadStage(qc, voucherId, sectionKey).catch((err: unknown) => {
    console.error('[job-marking] could not load the stage for No new damage', err);
    return null;
  });
  if (stage?.section?.locked) return 'locked';
  if (!stage?.section || stage.section.condition) return 'open';
  if (await loadConditionDraft(voucherId, sectionKey)) return 'open';
  // SectionCondition's id rule with no server condition and no phone draft:
  // the id minted once for this section, which the sheet reads back.
  const conditionId = getStableClientId(conditionClientIdScope(voucherId, sectionKey));
  const payload = noNewDamagePayload({ conditionId, section: stage.section, prefill: stage.prefill, draft: null, now: new Date() });
  if (!payload) return 'open';
  // Never adopt another phone's record on ID_CONFLICT: this save carries no new marks
  // and would drop the marks that phone recorded. The conflict opens the sheet instead.
  const result = await saveConditionOrQueue(voucherId, sectionKey, payload, { adoptExistingId: false });
  if (result.status === 'saved' || result.status === 'queued') await saveReadingsConfirm(voucherId, sectionKey, readingsOf(payload));
  return result.status;
}

/** Re-read the voucher's conditions and phone drafts, so the chips and the button catch up. */
function refresh(qc: QueryClient, voucherId: string): void {
  for (const queryKey of [conditionsQueryKey(voucherId), draftsQueryPrefix(voucherId)]) {
    qc.invalidateQueries({ queryKey }).catch((err: unknown) => console.error('[job-marking] could not refresh the stages', err));
  }
}

export interface NoNewDamage {
  busy: boolean;
  note: NoNewDamageNote | null;
  /** The button: with a voucher, record now; without one, remember the stage and run the start flow. */
  press: (sectionKey: string, voucher: JobVoucherRef | null, begin: () => void) => void;
  /** A voucher was started. True when the start was for No new damage (it is being recorded now). */
  afterStart: (voucher: JobVoucherRef) => boolean;
  /** Mark damage was pressed instead: drop a No new damage still waiting for its voucher. */
  forget: () => void;
}

/** "No new damage" in one tap; opens the sheet whenever it cannot record the stage as it stands. */
export function useNoNewDamage(openSheet: () => void): NoNewDamage {
  const qc = useQueryClient();
  const inFlight = useRef(false);
  const waiting = useRef<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<NoNewDamageNote | null>(null);

  const run = async (voucher: JobVoucherRef, sectionKey: string) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      const outcome = await record(qc, voucher, sectionKey);
      refresh(qc, String(voucher.id));
      setNote(NOTES[outcome] ?? null);
      if (outcome === 'open' || outcome === 'conflict') openSheet();
    } catch (err) {
      console.error('[job-marking] No new damage was not saved', err);
      openSheet();
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  return {
    busy,
    note,
    press: (sectionKey, voucher, begin) => {
      if (inFlight.current) return;
      setNote(null);
      if (voucher) return void run(voucher, sectionKey);
      waiting.current = sectionKey;
      begin();
    },
    afterStart: (voucher) => {
      const sectionKey = waiting.current;
      if (!sectionKey) return false;
      waiting.current = null;
      void run(voucher, sectionKey);
      return true;
    },
    forget: () => {
      waiting.current = null;
    },
  };
}
