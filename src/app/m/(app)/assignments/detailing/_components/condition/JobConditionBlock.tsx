'use client';

import { useId, useState, type ReactNode } from 'react';
import type { DetailingCard } from '@/lib/mobile/types';
import type { PrefillOutcome } from '@/app/m/(app)/voucher-forms/_components/formHelpers';
import { isTwoSectionRentalType, type RentalLeg } from '@/lib/vehicleVouchers/rentalLegs';
import { useJobVoucher, type JobVoucherState } from '../../_lib/useJobVoucher';
import { formKindOf, jobFormKind, visitRentalLegs, type JobFacts } from '@/lib/jobMarking/jobVoucher';
import { usePrepareJobVoucher } from '../../_lib/usePrepareJobVoucher';
import { CarComingBackField, ConditionUnreachable } from './JobConditionParts';
import JobConditionReady from './JobConditionReady';
import BreakdownFormBlock from './BreakdownFormBlock';
import { jobFactsOf } from './jobFacts';
import { normalizeVehiclePlate } from '@/lib/vehiclePlate';
import { cardForCarComingBack, legStartOf, legTitle } from './legStart';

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
  /** A rental visit's one leg (Open / Close): this block is that leg's voucher. Absent = the job's one voucher. */
  leg?: RentalLeg;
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

const onTwoSectionVoucher = (state: JobVoucherState): boolean =>
  state.kind === 'ready' && isTwoSectionRentalType(state.voucher.voucherType);

/**
 * An old two-section voucher holds both legs: the Open block shows it whole
 * (today's one block), so the Close block of the same visit shows nothing.
 */
const shownByOpenBlock = (leg: RentalLeg | undefined, facts: JobFacts, state: JobVoucherState): boolean =>
  leg === 'close' && visitRentalLegs(facts).includes('open') && onTwoSectionVoucher(state);

/**
 * The block's voucher; on a Close whose car the job does not name — an
 * Open-Close trip's (the job names the car going out), or a job with no
 * vehicle number — the car coming back that it is about (typed).
 */
function useBlockVoucher({ card, ccrName, viewerOnly, vehicleOutcome = null, locked = false, leg }: JobConditionBlockProps) {
  const facts = jobFactsOf(card, vehicleOutcome?.code ?? null);
  const asksPlate = leg === 'close' && (facts.visit?.openClose === true || !card.vehicleNumber?.trim());
  const [typedPlate, setTypedPlate] = useState('');
  const plate = asksPlate ? { plate: typedPlate } : {};
  const voucher = useJobVoucher(card, ccrName, vehicleOutcome, { locked, leg, ...plate });
  usePrepareJobVoucher(viewerOnly ? null : card, voucher.state, voucher.prepare, vehicleOutcome?.code ?? null);
  return { facts, asksPlate, typedPlate, setTypedPlate, voucher };
}

type BlockVoucher = ReturnType<typeof useBlockVoucher>;

/** What a leg's block hands the ready block: the card it is about, its title, what holds it, the plate asked first. */
function legReadyProps(p: JobConditionBlockProps, b: BlockVoucher, title: string | undefined) {
  const { asksPlate, typedPlate, voucher } = b;
  const editable = asksPlate && voucher.state.kind === 'none' && !p.viewerOnly && !p.locked;
  return {
    card: asksPlate ? cardForCarComingBack(p.card, typedPlate) : p.card,
    leg: p.leg,
    title,
    legStart: legStartOf(p.leg, voucher.link, asksPlate ? typedPlate : normalizeVehiclePlate(p.card.vehicleNumber ?? ''), asksPlate),
    beforeStart: editable ? <CarComingBackField plate={typedPlate} onUse={b.setTypedPlate} busy={voucher.starting} /> : null,
  };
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
export default function JobConditionBlock(props: JobConditionBlockProps): ReactNode {
  const { card, viewerOnly, onBeforeLeave, locked = false, leg } = props;
  const b = useBlockVoucher(props);
  const { state, start, starting, startError, conflict } = b.voucher;
  const headingId = useId();
  if (showsBreakdownForm(state, jobFormKind(b.facts) === 'breakdown')) {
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
  if (shownByOpenBlock(leg, b.facts, state)) return null;
  // A leg's own block is titled by its leg; on an old two-section voucher it is today's one block.
  const title = leg && !onTwoSectionVoucher(state) ? legTitle(leg) : undefined;
  switch (state.kind) {
    case 'off':
      return null;
    case 'loading':
      return <p role="status" className="m-0 text-mobile-support text-neutral-600">Checking vehicle condition…</p>;
    case 'unreachable':
      return <ConditionUnreachable card={card} headingId={headingId} title={title} />;
    default:
      return (
        <JobConditionReady
          {...legReadyProps(props, b, title)}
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

/**
 * The page's Vehicle condition: one block per rental leg the caller's visit
 * works (an Open-Close trip: an Open block and a Close block, each its own
 * voucher), else the job's one block as before.
 */
export function JobConditionBlocks(props: Omit<JobConditionBlockProps, 'leg'>): ReactNode {
  const facts = jobFactsOf(props.card, props.vehicleOutcome?.code ?? null);
  const legs = jobFormKind(facts) === 'rental' ? visitRentalLegs(facts) : [];
  if (legs.length === 0) return <JobConditionBlock {...props} />;
  return legs.map((leg) => <JobConditionBlock key={leg} {...props} leg={leg} />);
}
