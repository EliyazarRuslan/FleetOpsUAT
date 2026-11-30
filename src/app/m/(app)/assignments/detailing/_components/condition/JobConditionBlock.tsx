'use client';

import { useId, type ReactNode } from 'react';
import { jobFormKind } from '@/lib/jobMarking/jobVoucher';
import type { DetailingCard } from '@/lib/mobile/types';
import type { PrefillOutcome } from '@/app/m/(app)/voucher-forms/_components/formHelpers';
import { useJobVoucher, type FormConflict } from '../../_lib/useJobVoucher';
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
  /** The server refused this job's form (the other one is signed), or opened one (null) — the page blocks Submit on it. */
  onFormConflict?: (conflict: FormConflict | null) => void;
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
  onFormConflict,
}: JobConditionBlockProps): ReactNode {
  const { state, start, prepare, starting, startError, conflict } = useJobVoucher(card, ccrName, vehicleOutcome, onFormConflict);
  usePrepareJobVoucher(viewerOnly ? null : card, state, prepare, vehicleOutcome?.code ?? null);
  const headingId = useId();
  const breakdown = jobFormKind(jobFactsOf(card, vehicleOutcome?.code ?? null)) === 'breakdown';
  if (breakdown && state.kind !== 'off' && state.kind !== 'loading' && state.kind !== 'unreachable') {
    return (
      <BreakdownFormBlock
        headingId={headingId}
        voucher={state.kind === 'ready' ? state.voucher : null}
        viewerOnly={viewerOnly}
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
