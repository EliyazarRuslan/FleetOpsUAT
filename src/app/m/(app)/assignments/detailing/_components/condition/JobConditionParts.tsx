'use client';

import { Fragment, useId, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { cn } from '@/lib/utils';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import StatusBadge, { type StatusTone } from '@/components/ui/StatusBadge';
import { jobFormKind, type JobStage } from '@/lib/jobMarking/jobVoucher';
import { voucherFormRoute } from '@/lib/mobile/routes';
import { sectionAnchorId } from '@/app/m/(app)/voucher-forms/_components/voucherLegs';
import type { DetailingCard } from '@/lib/mobile/types';
import type { RentalFamilyId } from '@/lib/vehicleVouchers/families';
import { jobVoucherQueryKey } from '../../_lib/useJobVoucher';
import { jobFactsOf } from './jobFacts';
import { isValidVehiclePlate, normalizeVehiclePlate, VEHICLE_PLATE_MESSAGE } from '@/lib/vehiclePlate';
import type { StageState, StageSummary } from './jobConditionSummary';

const STATE_TONE: Record<StageState, StatusTone> = {
  none: 'neutral',
  recorded: 'info',
  signed: 'success',
  unknown: 'neutral',
};

/** The block's heading: "Vehicle condition", or a rental leg's own block ("Open rental" / "Close rental"). */
export function ConditionHeading({ id, title = 'Vehicle condition' }: { id: string; title?: string }) {
  return (
    <h4 id={id} className="m-0 text-mobile-caption font-semibold text-neutral-700">
      {title}
    </h4>
  );
}

/** "Could not load" — never blocks the rest of the Vehicle section. Try again reads the job's voucher again. */
export function ConditionUnreachable({ card, headingId, title }: { card: DetailingCard; headingId: string; title?: string }) {
  const queryClient = useQueryClient();
  const retry = () =>
    void queryClient
      .invalidateQueries({ queryKey: jobVoucherQueryKey(card.id, jobFormKind(jobFactsOf(card))) })
      .catch((err: unknown) => console.error('[job-marking] voucher refetch failed', err));
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2 border-t border-[var(--color-warm-border)] pt-4">
      <ConditionHeading id={headingId} title={title} />
      <p className="m-0 text-mobile-support text-neutral-600">Could not load vehicle condition. Check your connection.</p>
      <Button type="button" variant="command" onClick={retry} className="self-start">Try again</Button>
    </section>
  );
}

/**
 * A chip's status line, set so it can wrap inside its badge: it breaks between
 * the " · " parts (each part stays whole where it fits) and is never cut short.
 */
function StatusLine({ line }: { line: string }) {
  return (
    <span className="min-w-0">
      {line.split(' · ').map((part, i) => (
        <Fragment key={part}>
          {i > 0 && ' '}
          <span className="inline-block">{i > 0 ? `· ${part}` : part}</span>
        </Fragment>
      ))}
    </span>
  );
}

interface StageChipsProps {
  stages: readonly JobStage[];
  selectedKey: string | null;
  /** Stages not open yet: shown, greyed, and cannot be picked. */
  closedKeys?: ReadonlySet<string>;
  summaryOf: (sectionKey: string) => StageSummary;
  onSelect: (sectionKey: string) => void;
}

/**
 * One chip per stage, single-select. The selected one carries a check mark and
 * a heavier border, not colour alone. The check sits on the chip's corner, so
 * the label keeps the chip's full width. A long status line wraps inside its
 * badge and the chip grows taller — nothing spills out of the chip.
 */
export function StageChips({ stages, selectedKey, closedKeys, summaryOf, onSelect }: StageChipsProps) {
  return (
    <div role="group" aria-label="Stage" className="grid grid-cols-2 gap-2">
      {stages.map((stage) => {
        const selected = stage.sectionKey === selectedKey;
        const closed = closedKeys?.has(stage.sectionKey) === true;
        const summary = summaryOf(stage.sectionKey);
        return (
          <button
            key={stage.sectionKey}
            type="button"
            aria-pressed={selected}
            disabled={closed}
            onClick={() => onSelect(stage.sectionKey)}
            className={cn(
              'interactive relative flex min-h-16 min-w-0 flex-col items-start justify-center gap-1 rounded-md border bg-white px-3 py-2 text-left',
              closed && 'cursor-not-allowed border-dashed border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] opacity-60',
              !closed && selected && 'border-2 border-[var(--color-charcoal)] bg-[var(--color-muted-bg)]',
              !closed && !selected && 'border-[var(--color-warm-border)] hover:border-[var(--color-primary)]',
            )}
          >
            <span className="w-full break-words text-mobile-support font-semibold text-[var(--color-charcoal)]">{stage.label}</span>
            {selected && (
              <span aria-hidden className="absolute -right-1.5 -top-1.5 flex size-5 items-center justify-center rounded-full bg-[var(--color-charcoal)] text-white">
                <svg className="size-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                </svg>
              </span>
            )}
            <StatusBadge tone={STATE_TONE[summary.state]} size="sm" className="max-w-full shrink whitespace-normal [&>span:first-child]:shrink-0">
              <StatusLine line={summary.line} />
            </StatusBadge>
          </button>
        );
      })}
    </div>
  );
}

const TERMS: readonly { family: RentalFamilyId; label: string }[] = [
  { family: 'rental-st', label: 'Short-term' },
  { family: 'rental-lt', label: 'Long-term' },
];

/** Asked once, before a rental job's first voucher: which rental form it takes. */
export function RentalTermQuestion({ busy, onPick }: { busy: boolean; onPick: (family: RentalFamilyId) => void }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="card p-4">
      <h5 id={headingId} className="m-0 text-mobile-body font-semibold text-[var(--color-charcoal)]">
        Short-term or long-term rental?
      </h5>
      <p className="m-0 mt-1 text-mobile-support text-neutral-600">This picks the rental form the marks go on.</p>
      <div className="mt-3 grid grid-cols-2 gap-3">
        {TERMS.map((term) => (
          <button
            key={term.family}
            type="button"
            onClick={() => onPick(term.family)}
            disabled={busy}
            className="interactive min-h-14 rounded-md border border-[var(--color-warm-border)] bg-white px-3 text-mobile-body font-semibold text-[var(--color-charcoal)] hover:border-[var(--color-primary)] disabled:opacity-50"
          >
            {term.label}
          </button>
        ))}
      </div>
    </section>
  );
}

interface CarComingBackProps {
  /** The plate in use ('' = none yet). */
  plate: string;
  /** A new, valid plate, normalised (no spaces or hyphens, upper case). */
  onUse: (plate: string) => void;
  busy: boolean;
}

/**
 * A Close whose car the job does not name (an Open-Close trip's, or a job
 * with no vehicle number) is about the car the CCR takes back: its plate is
 * asked before the Close voucher starts. Checked like the Voucher Forms page's
 * (the shared plate rule) and used only on Enter or with the button — never
 * on every keystroke or on leaving the box (each plate is a lookup of that
 * car's Open voucher, and a half-typed plate must not start a Close).
 */
export function CarComingBackField({ plate, onUse, busy }: CarComingBackProps) {
  const id = useId();
  const [typed, setTyped] = useState(plate);
  const next = normalizeVehiclePlate(typed);
  const valid = isValidVehiclePlate(next);
  const commit = () => {
    if (!valid || busy) return;
    setTyped(next);
    if (next !== plate) onUse(next);
  };
  return (
    <div className="flex flex-col gap-2">
      <Input
        id={id}
        label="Car coming back"
        required
        inputSize="lg"
        value={typed}
        autoCapitalize="characters"
        autoComplete="off"
        placeholder="Plate of the car you take back"
        hint={typed !== '' && !valid ? VEHICLE_PLATE_MESSAGE : 'Needed before its Close voucher can start.'}
        onChange={(e) => setTyped(e.target.value)}
        onKeyDown={(e) => {
          // Enter uses the plate; it must not submit the job form around it.
          if (e.key !== 'Enter') return;
          e.preventDefault();
          commit();
        }}
      />
      <Button type="button" variant="command" onClick={commit} disabled={busy || !valid} className="self-start">
        Use this plate
      </Button>
    </div>
  );
}

interface OpenVoucherLinkProps {
  voucherId: number;
  /** Saves the job form first; resolves false to stay (its own error is shown). */
  onBeforeLeave?: () => Promise<boolean>;
  /** Land on this stage's card in the editor (a sign gate names it). */
  sectionKey?: string;
  /** Link text; default "Open voucher". */
  label?: string;
}

/**
 * "Open voucher", styled as a link: leaves for the voucher editor only once
 * the job form is saved, so nothing typed on the job is lost. One press at a
 * time; busy while the save runs.
 */
export function OpenVoucherLink({ voucherId, onBeforeLeave, sectionKey, label = 'Open voucher' }: OpenVoucherLinkProps) {
  const router = useRouter();
  const pathname = usePathname();
  const inFlight = useRef(false);
  const [leaving, setLeaving] = useState(false);

  const open = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setLeaving(true);
    try {
      const saved = onBeforeLeave ? await onBeforeLeave() : true;
      // A recovery job opens under the Recovery tab; its voucher returns there.
      const route = voucherFormRoute(voucherId, { from: pathname.startsWith('/m/recoveries') ? 'recovery' : 'job' });
      if (saved) router.push(sectionKey ? `${route}#${sectionAnchorId(sectionKey)}` : route);
    } catch (err) {
      console.error('[job-marking] could not save the job before opening the voucher', err);
    } finally {
      inFlight.current = false;
      setLeaving(false);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void open()}
      aria-busy={leaving || undefined}
      aria-disabled={leaving || undefined}
      className="interactive inline-flex min-h-11 items-center text-mobile-support font-semibold text-[var(--color-primary-accessible)] underline underline-offset-2 aria-disabled:opacity-60"
    >
      {leaving ? 'Saving job…' : label}
    </button>
  );
}
