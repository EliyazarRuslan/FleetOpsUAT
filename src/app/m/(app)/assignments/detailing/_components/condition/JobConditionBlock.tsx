'use client';

import { useId, type ReactNode } from 'react';
import type { DetailingCard } from '@/lib/mobile/types';
import type { PrefillOutcome } from '@/app/m/(app)/voucher-forms/_components/formHelpers';
import { useJobVoucher, type JobVoucherState } from '../../_lib/useJobVoucher';
import { formKindOf, jobFormKind } from '@/lib/jobMarking/jobVoucher';
import { usePrepareJobVoucher } from '../../_lib/usePrepareJobVoucher';
import { ConditionUnreachable } from './JobConditionParts';
import JobConditionReady from './JobConditionReady';
import BreakdownFormBlock from './BreakdownFormBlock';
import { jobFactsOf } from './jobFacts';

interface JobConditionBlockProps {
  card: DetailingCard;
  ccrName: string;
  /** The caller is only viewing this job (not on it) — everything read-only. */
  viewerOnly: boolean;
  /** Runs before Open voucher leaves the job form (the page saves it); false = stay. */
  onBeforeLeave?: () => Promise<boolean>;
  /** The SRT's live Vehicle outcome pick — a recovery fixed on site / outsourced takes the Service Breakdown Form. */
  vehicleOutcome?: PrefillOutcome | null;
  /** The visit is filed: show the form the job really has; nothing new can be started. */
  locked?: boolean;
}

/**
 * The Service Breakdown Form block shows for the job's breakdown form, or —
 * before one exists — when the SRT's pick asks for it. A voucher of another
 * form on the job (e.g. its exchange form, kept when signed or marked, or on
 * a filed job) keeps showing that form's own block.
 */
function showsBreakdownForm(state: JobVoucherState, pickAsksForIt: boolean): boolean {
  if (state.kind === 'ready') return formKindOf(state.voucher.voucherType) === 'breakdown';
  return state.kind === 'none' && pickAsksForIt;
}

/**
 * Vehicle condition in the job form: the job voucher's stages as chips, and
 * Mark damage opening the voucher's own marking card in a sheet. Never part
 * of the form's required fields or lock — it stays usable after the job
 * form goes read-only, until the stage is signed.
 *
 * This component only switches on what is known about the job's voucher; the
 * rest (and its hooks) mounts in JobConditionReady, never while the block is off.
 */
export default function JobConditionBlock({
  card,
  ccrName,
  viewerOnly,
  onBeforeLeave,
  vehicleOutcome = null,
  locked = false,
}: JobConditionBlockProps): ReactNode {
  const { state, start, prepare, starting, startError, conflict } = useJobVoucher(card, ccrName, vehicleOutcome, { locked });
  usePrepareJobVoucher(viewerOnly ? null : card, state, prepare, vehicleOutcome?.code ?? null);
  const headingId = useId();
  if (showsBreakdownForm(state, jobFormKind(jobFactsOf(card, vehicleOutcome?.code ?? null)) === 'breakdown')) {
    return (
      <BreakdownFormBlock
        headingId={headingId}
        voucher={state.kind === 'ready' ? state.voucher : null}
        viewerOnly={viewerOnly || locked}
        start={start}
        starting={starting}
        startError={startError}
        conflict={conflict}
        onBeforeLeave={onBeforeLeave}
      />
    );
  }
  switch (state.kind) {
    case 'off':
      return null;
    case 'loading':
      return <p role="status" className="m-0 text-mobile-support text-neutral-600">Checking vehicle condition…</p>;
    case 'unreachable':
      return <ConditionUnreachable card={card} headingId={headingId} />;
    default:
      return (
        <JobConditionReady
          card={card}
          viewerOnly={viewerOnly}
          onBeforeLeave={onBeforeLeave}
          headingId={headingId}
          voucher={state.kind === 'ready' ? state.voucher : null}
          start={start}
          starting={starting}
          startError={startError}
        />
      );
  }
}
