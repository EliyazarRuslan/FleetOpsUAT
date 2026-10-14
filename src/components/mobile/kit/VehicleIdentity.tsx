import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import type { StatusWord } from '@/lib/mobile/statusLanguage';
import { PinIcon } from '../recovery-row/icons';
import StatusWordBadge from './StatusWordBadge';

export type OwnershipKind = 'mine' | 'pool' | 'other' | 'unassigned';

export interface Ownership {
  kind: OwnershipKind;
  label: string;
}

export interface VehicleIdentityProps {
  /** Plate — the dominant element. '—' when unknown. */
  plate: string;
  model?: string | null;
  /** Job type, e.g. "Detailing", "Breakdown", "Open rental". */
  jobType: string;
  /** Short task summary (two lines max). */
  task?: string | null;
  /** Full, usable location — wraps, never truncated. */
  location?: string | null;
  ownership?: Ownership | null;
  /** The ONE primary signal (urgency / state). Red only when actionable. */
  signal?: StatusWord | null;
  /** Secondary line, e.g. "Reported 2h ago". */
  meta?: string | null;
  /** Small neutral facts, e.g. "Tow required". Not status colours. */
  facts?: readonly string[];
  size?: 'md' | 'lg';
  /** Makes the plate a stretched button that opens the record (whole card is the target). */
  onOpen?: () => void;
  /** Accessible suffix for the open button, e.g. "open job". */
  openHint?: string;
  children?: ReactNode;
}

const OWNERSHIP_CLASS: Record<OwnershipKind, string> = {
  mine: 'font-semibold text-charcoal',
  pool: 'font-semibold text-[var(--color-primary-accessible)]',
  other: 'text-neutral-600',
  unassigned: 'text-[var(--color-warning)]',
};

function Plate({ plate, size, onOpen, openHint }: Pick<VehicleIdentityProps, 'plate' | 'size' | 'onOpen' | 'openHint'>) {
  const text = cn('font-bold tabular-nums tracking-label text-charcoal', size === 'lg' ? 'text-xl' : 'text-lg');
  if (!onOpen) return <span className={text}>{plate}</span>;
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        text,
        'interactive text-left after:absolute after:inset-0 after:rounded-lg after:content-[""]',
        'focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-charcoal focus-visible:after:outline',
      )}
    >
      {plate}
      {openHint && <span className="sr-only">, {openHint}</span>}
    </button>
  );
}

/**
 * Plate-led identity block shared by job and recovery cards (and later the
 * visit headers): plate, model + job type, short task, full location,
 * ownership and one primary signal. References live in `VehicleRefs`.
 */
export default function VehicleIdentity({
  plate,
  model,
  jobType,
  task,
  location,
  ownership,
  signal,
  meta,
  facts = [],
  size = 'md',
  onOpen,
  openHint,
  children,
}: VehicleIdentityProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col">
          <h3 className="m-0">
            <Plate plate={plate} size={size} onOpen={onOpen} openHint={openHint} />
          </h3>
          <p className="text-mobile-label font-semibold uppercase tracking-label text-neutral-500">
            {[jobType, model].filter(Boolean).join(' · ')}
          </p>
        </div>
        {signal && <StatusWordBadge word={signal} className="mt-1" />}
      </div>
      {task && <p className="break-words text-mobile-body text-charcoal">{task}</p>}
      {location && (
        <p className="flex items-start gap-1.5 text-mobile-support text-neutral-600">
          <PinIcon className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0 break-words">{location}</span>
        </p>
      )}
      {facts.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Job needs">
          {facts.map((f) => (
            <li
              key={f}
              className="rounded-sm border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] px-2 py-0.5 text-mobile-label font-semibold text-neutral-700"
            >
              {f}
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
      {children}
    </div>
  );
}
