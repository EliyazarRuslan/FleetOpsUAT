'use client';

import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { JobVoucherRef } from '@/lib/jobMarking/jobVoucher';
import type { LocalDraft } from '@/app/m/(app)/voucher-forms/_components/condition/conditionApi';
import { refreshStages, rereadDrafts, stageSaved } from './conditionQueries';
import { settleStage } from './stageSettle';

/** Why a press did not open the sheet, in the driver's words (see `StageStart`). */
const REFUSALS = {
  connect: 'Connect once to load this stage. After that, marking works offline.',
  latest: 'Could not load the latest saved marks. Connect and try again.',
} as const;

type Phase = 'closed' | 'opening' | 'open' | 'refused';

export interface MarkingSheet {
  /** The sheet is mounted. */
  open: boolean;
  /** A press is bringing the stage up to date before the sheet mounts. */
  opening: boolean;
  /** The last press opened nothing: the reason to show, else null. */
  refusal: string | null;
  /** The stage the sheet is (being) opened on. */
  sectionKey: string | null;
  /** The stage's latest state when that is a queued save with no phone draft left (see `settleStage`). */
  queuedCopy: LocalDraft | null;
  show: (voucher: JobVoucherRef, sectionKey: string) => void;
  close: () => void;
  /** Handed to the marking card as its "a save reached the server" callback. */
  onSaved: () => void;
}

interface SheetState {
  phase: Phase;
  sectionKey: string | null;
  queuedCopy: LocalDraft | null;
  refusal: string | null;
}

const CLOSED: SheetState = { phase: 'closed', sectionKey: null, queuedCopy: null, refusal: null };

/**
 * The marking sheet's open state. The card inside keeps its marks in its own
 * state and is unmounted on Done, so the sheet only mounts once the stage's
 * latest saved state is in the block's data (`settleStage`), and the data is
 * read again after every session.
 */
export function useMarkingSheet(voucherId: string, beforeMount: () => void): MarkingSheet {
  const qc = useQueryClient();
  const settling = useRef(false);
  const [state, setState] = useState<SheetState>(CLOSED);
  const [sessions, setSessions] = useState(0);

  // The shared hook reads the phone drafts once and keeps them: read them
  // again when the block mounts and — with the conditions — after each sheet
  // session. This runs after the sheet has unmounted, so the card's unmount
  // flush has already issued its phone-draft write (a commit runs its effect
  // cleanups before its effects) and the read sees it.
  useEffect(() => {
    if (voucherId === '') return;
    if (sessions === 0) void rereadDrafts(qc, voucherId);
    else refreshStages(qc, voucherId);
  }, [qc, sessions, voucherId]);

  const show = async (voucher: JobVoucherRef, sectionKey: string) => {
    if (settling.current) return;
    settling.current = true;
    setState({ ...CLOSED, phase: 'opening', sectionKey });
    try {
      const start = await settleStage(qc, String(voucher.id), sectionKey);
      if (start.ready) beforeMount();
      setState(
        start.ready
          ? { ...CLOSED, phase: 'open', sectionKey, queuedCopy: start.queuedCopy }
          : { ...CLOSED, phase: 'refused', sectionKey, refusal: REFUSALS[start.reason] },
      );
    } catch (err) {
      console.error('[job-marking] could not open the marking sheet', err);
      setState({ ...CLOSED, phase: 'refused', sectionKey, refusal: REFUSALS.latest });
    } finally {
      settling.current = false;
    }
  };

  return {
    open: state.phase === 'open',
    opening: state.phase === 'opening',
    refusal: state.refusal,
    sectionKey: state.sectionKey,
    queuedCopy: state.queuedCopy,
    show: (voucher, sectionKey) => void show(voucher, sectionKey),
    close: () => {
      setState(CLOSED);
      setSessions((n) => n + 1);
    },
    onSaved: () => {
      if (state.sectionKey) stageSaved(qc, voucherId, state.sectionKey);
    },
  };
}
