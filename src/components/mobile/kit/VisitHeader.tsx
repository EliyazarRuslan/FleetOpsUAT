import type { ReactNode } from 'react';
import type { Workflow } from '@/lib/mobile/workflows';
import { PinIcon } from '../recovery-row/icons';
import StatusWordPill from './StatusWordPill';
import TonePill from './TonePill';
import type { VehicleIdentityProps } from './VehicleIdentity';
import VehicleRefs, { type VehicleRef } from './VehicleRefs';
import VisitProgress from './VisitProgress';
import { visitHeaderLines } from './visitHeaderLines';

interface VisitHeaderProps extends Omit<VehicleIdentityProps, 'size' | 'onOpen' | 'openHint' | 'children'> {
  /** Scheduled time, e.g. "09:30" — joins the meta line. */
  time?: string | null;
  /** Job reference, e.g. "JOB-000412" — joins the meta line. */
  jobRef?: string | null;
  /** Customer company — shown after the model. */
  company?: string | null;
  agreement?: string | null;
  /** Extra pills beside the status word (e.g. "Early job"). */
  badges?: ReactNode;
  /** Progress from a `@/lib/mobile/workflows` builder; null = no sequence to show. */
  workflow?: Workflow | null;
  refs?: readonly VehicleRef[];
  /** Extra context under the progress (e.g. location-sharing state). */
  children?: ReactNode;
}

const NO_REFS: readonly VehicleRef[] = [];
const NO_FACTS: readonly string[] = [];

const OWNERSHIP_CLASS = {
  mine: 'font-semibold text-charcoal',
  pool: 'font-semibold text-[var(--color-primary-accessible)]',
  other: 'text-neutral-600',
  unassigned: 'text-[var(--color-warning)]',
} as const;

/**
 * The visit's identity at the top of a form or detail screen (phone v2):
 * meta line (job type · time · ref), the plate, model · company, location,
 * the status word and any extra pills, the visit's own progress sequence,
 * and references behind a disclosure.
 */
export default function VisitHeader({
  plate,
  model,
  company,
  agreement,
  jobType,
  time,
  jobRef,
  task,
  location,
  ownership,
  signal,
  meta,
  facts = NO_FACTS,
  badges,
  workflow,
  refs = NO_REFS,
  children,
}: VisitHeaderProps) {
  const lines = visitHeaderLines({ jobType, time, jobRef, model, company });
  return (
    <header className="mobile-card flex flex-col gap-3 p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="text-mobile-label font-medium text-neutral-600">{lines.meta}</p>
          <h2 className="m-0 break-words text-mobile-plate font-bold tabular-nums text-charcoal">{plate}</h2>
          {lines.vehicle && <p className="break-words text-mobile-support text-neutral-600">{lines.vehicle}</p>}
          {agreement && <p className="break-words text-mobile-support tabular-nums text-neutral-600">{agreement}</p>}
        </div>
        {(signal || badges) && (
          <div className="flex shrink-0 flex-col items-end gap-1.5">
            {signal && <StatusWordPill word={signal} />}
            {badges}
          </div>
        )}
      </div>
      {task && <p className="break-words text-mobile-support text-charcoal">{task}</p>}
      {location && (
        <p className="flex items-start gap-1.5 text-mobile-support text-neutral-700">
          <PinIcon className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0 break-words">{location}</span>
        </p>
      )}
      {facts.length > 0 && (
        <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0" aria-label="Job needs">
          {facts.map((f) => (
            <li key={f}>
              <TonePill tone="neutral">{f}</TonePill>
            </li>
          ))}
        </ul>
      )}
      {(ownership || meta) && (
        <p className="flex flex-wrap items-baseline gap-x-2 text-mobile-support">
          {ownership && <span className={OWNERSHIP_CLASS[ownership.kind]}>{ownership.label}</span>}
          {meta && <span className="text-neutral-500">{meta}</span>}
        </p>
      )}
      {workflow && <VisitProgress workflow={workflow} summary={false} />}
      {children}
      <VehicleRefs refs={refs} />
    </header>
  );
}
