'use client';

import { useRef, useState } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { JobVoucherRef } from '@/lib/jobMarking/jobVoucher';
import { isOfflineError, mobileApi, MobileApiError } from '@/lib/mobile/client';
import { getStableClientId } from '@/lib/offline/clientId';
import { loadConditionDraft, type ConditionPayload } from '@/lib/offline/vehicleCondition';
import { conditionClientIdScope } from '@/app/m/(app)/voucher-forms/_components/condition/conditionScope';
import { saveReadingsConfirm } from '@/app/m/(app)/voucher-forms/_components/condition/readingsConfirm';
import { readConditionsFresh, readPrefillFresh, refreshStages, serverMovedOn } from './conditionQueries';
import { noNewDamagePayload, readingsOf } from './noNewDamage';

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

/**
 * The stage as the server has it now — read directly (never the cache, never
 * a join onto a query that may sit paused offline) and stored where the
 * block's hook reads it.
 */
async function loadStage(qc: QueryClient, voucherId: string, sectionKey: string) {
  const [sections, prefills] = await Promise.all([readConditionsFresh(qc, voucherId), readPrefillFresh(qc, voucherId)]);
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
  let stage: Awaited<ReturnType<typeof loadStage>>;
  try {
    stage = await loadStage(qc, voucherId, sectionKey);
  } catch (err) {
    // No connection: say so. Marking itself works offline; this one tap does not.
    if (isOfflineError(err)) return 'offline';
    console.error('[job-marking] could not read the stage for No new damage', err);
    return 'open';
  }
  if (!stage.section) return 'open';
  if (stage.section.locked) return 'locked';
  if (stage.section.condition || (await loadConditionDraft(voucherId, sectionKey))) return 'open';
  // SectionCondition's id rule with no server condition and no phone draft:
  // the id minted once for this section, which the sheet reads back.
  const conditionId = getStableClientId(conditionClientIdScope(voucherId, sectionKey));
  const payload = noNewDamagePayload({ conditionId, section: stage.section, prefill: stage.prefill, draft: null, now: new Date() });
  return payload ? sendLive(voucherId, sectionKey, payload) : 'open';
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
export function useNoNewDamage(openSheet: (voucher: JobVoucherRef, sectionKey: string) => void): NoNewDamage {
  const qc = useQueryClient();
  const inFlight = useRef(false);
  const waiting = useRef<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<NoNewDamageNote | null>(null);

  const run = async (voucher: JobVoucherRef, sectionKey: string) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    const voucherId = String(voucher.id);
    try {
      const outcome = await record(qc, voucher, sectionKey);
      setNote(NOTES[outcome] ?? null);
      // Saved, or refused over a record this phone has not seen: what was read before is out of date,
      // and the sheet opens only on a read made after (see settleStage).
      if (outcome === 'saved' || outcome === 'conflict') serverMovedOn(qc, voucherId);
      else refreshStages(qc, voucherId);
      if (outcome === 'open' || outcome === 'conflict') openSheet(voucher, sectionKey);
    } catch (err) {
      console.error('[job-marking] No new damage was not saved', err);
      setNote(NOTES.failed ?? null);
      refreshStages(qc, voucherId);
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
