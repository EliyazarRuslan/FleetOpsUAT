'use client';

import { useRef, useState } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { JobVoucherRef } from '@/lib/jobMarking/jobVoucher';
import { isOfflineError, mobileApi, MobileApiError } from '@/lib/mobile/client';
import { getStableClientId } from '@/lib/offline/clientId';
import { loadConditionDraft, type ConditionPayload } from '@/lib/offline/vehicleCondition';
import type { ConditionsSection, PrefillSection } from '@/app/m/(app)/voucher-forms/_components/condition/conditionApi';
import { conditionClientIdScope } from '@/app/m/(app)/voucher-forms/_components/condition/conditionScope';
import { saveReadingsConfirm } from '@/app/m/(app)/voucher-forms/_components/condition/readingsConfirm';
import { prefillQueryKey } from '@/app/m/(app)/voucher-forms/_components/condition/useVoucherConditions';
import { noNewDamagePayload, readingsOf } from './noNewDamage';

// The keys useVoucherConditions reads, so the block's own hook sees what is loaded and saved here.
const conditionsQueryKey = (voucherId: string) => ['mobile-voucher-conditions', voucherId] as const;
const draftsQueryPrefix = (voucherId: string) => ['mobile-voucher-condition-drafts', voucherId] as const;

/** What a press came to. Only `saved` wrote anything; `open` = open the sheet instead. */
type Outcome = 'saved' | 'locked' | 'conflict' | 'open' | 'offline' | 'failed';

export interface NoNewDamageNote {
  text: string;
  /** Saved is announced politely; a refusal or failure is an alert. */
  role: 'status' | 'alert';
  tone: 'success' | 'neutral' | 'danger';
}

const NOTES: Partial<Record<Outcome, NoNewDamageNote>> = {
  saved: { text: 'Saved', role: 'status', tone: 'success' },
  locked: { text: 'This stage is already signed.', role: 'alert', tone: 'neutral' },
  offline: { text: 'No connection. Use Mark damage — it works offline.', role: 'alert', tone: 'danger' },
  failed: { text: 'Could not save. Try again.', role: 'alert', tone: 'danger' },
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

/** Always a fresh server read (never the cache), stored on the key the block's hook reads. */
function fresh<T>(qc: QueryClient, queryKey: readonly unknown[], url: string): Promise<T[]> {
  return qc.fetchQuery({ queryKey, queryFn: () => getSections<T>(url), staleTime: 0, retry: false });
}

async function loadStage(qc: QueryClient, voucherId: string, sectionKey: string) {
  const base = `/api/mobile/voucher-forms/${voucherId}`;
  const [sections, prefills] = await Promise.all([
    fresh<ConditionsSection>(qc, conditionsQueryKey(voucherId), `${base}/conditions`),
    fresh<PrefillSection>(qc, prefillQueryKey(voucherId), `${base}/prefill`),
  ]);
  return {
    section: sections.find((s) => s.sectionKey === sectionKey) ?? null,
    prefill: prefills.find((s) => s.sectionKey === sectionKey) ?? null,
  };
}

/** Why a live save failed, in the outcome's terms. Logs anything unexpected. */
function failureOf(err: unknown): Outcome {
  if (isOfflineError(err)) return 'offline';
  if (err instanceof MobileApiError && err.status === 409) return err.code === 'SECTION_LOCKED' ? 'locked' : 'conflict';
  console.error('[job-marking] No new damage was not saved', err);
  return 'failed';
}

/**
 * Live only: a direct PUT, never queued and with no phone mirror, so it can
 * never replay later over a record that changed meanwhile.
 */
async function sendLive(voucherId: string, sectionKey: string, payload: ConditionPayload): Promise<Outcome> {
  try {
    await mobileApi.put(`/api/mobile/voucher-forms/${voucherId}/conditions/${encodeURIComponent(sectionKey)}`, payload);
  } catch (err) {
    return failureOf(err);
  }
  await saveReadingsConfirm(voucherId, sectionKey, readingsOf(payload));
  return 'saved';
}

/**
 * Records "nothing new" for one stage of a draft voucher — or says to open the
 * sheet instead. Decided on a fresh server read only: a stage that has a
 * condition, a phone draft or a signature is never written.
 */
async function record(qc: QueryClient, voucher: JobVoucherRef, sectionKey: string): Promise<Outcome> {
  if (voucher.status !== 'DRAFT') return 'open';
  const voucherId = String(voucher.id);
  const stage = await loadStage(qc, voucherId, sectionKey).catch((err: unknown) => {
    console.error('[job-marking] could not read the stage for No new damage', err);
    return null;
  });
  if (!stage?.section) return 'open';
  if (stage.section.locked) return 'locked';
  if (stage.section.condition || (await loadConditionDraft(voucherId, sectionKey))) return 'open';
  // SectionCondition's id rule with no server condition and no phone draft:
  // the id minted once for this section, which the sheet reads back.
  const conditionId = getStableClientId(conditionClientIdScope(voucherId, sectionKey));
  const payload = noNewDamagePayload({ conditionId, section: stage.section, prefill: stage.prefill, draft: null, now: new Date() });
  return payload ? sendLive(voucherId, sectionKey, payload) : 'open';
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
      setNote(NOTES[outcome] ?? null);
      if (outcome === 'open' || outcome === 'conflict') openSheet();
    } catch (err) {
      console.error('[job-marking] No new damage was not saved', err);
      setNote(NOTES.failed ?? null);
    } finally {
      refresh(qc, String(voucher.id));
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
