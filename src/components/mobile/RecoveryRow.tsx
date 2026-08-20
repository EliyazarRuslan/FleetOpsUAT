'use client';

import { cn } from '@/lib/utils';
import StatusBadge from '@/components/ui/StatusBadge';
import { formatRelative } from '@/lib/mobile/format';
import type { RecoveryDto } from '@/lib/mobile/types';

/**
 * List item shape for the recoveries screen. `detailId` is the human-readable
 * job reference served by /api/mobile/recoveries; kept optional here so the row
 * stays compatible while the API DTO picks the field up.
 */
export type RecoveryListItem = RecoveryDto & {
  detailId?: string | null;
  /** Source fc_detailing_jobs.id — tap opens the Recoveries Form on this job. */
  sourceJobId?: string | null;
};

interface RecoveryRowProps {
  recovery: RecoveryListItem;
  onClick: () => void;
  /** Renders the Accept button on unclaimed pool rows. */
  onAccept?: () => void;
  accepting?: boolean;
  className?: string;
}

/**
 * One row on the mobile-web Recoveries list screen.
 *
 * Mirrors the native Android `RecoveryRow` composable:
 *  - Leading truck avatar (gold-tinted circle)
 *  - Title: vehiclePlate || vehicleNumber (semibold)
 *  - Job ref caption (detailId, monospace) when present
 *  - Subtitle: vehicleModel
 *  - customerName badge (info tone)
 *  - Urgency chip: URGENT → danger, OPEN → warning, else → neutral
 *  - Severity chip via StatusBadge auto-tone
 *  - summary (2-line clamp)
 *  - location with pin icon
 *  - relative reportedAt timestamp (monospace)
 */
export default function RecoveryRow({ recovery, onClick, onAccept, accepting, className }: RecoveryRowProps) {
  const title = recovery.vehiclePlate || recovery.vehicleNumber;
  const urgencyTone = resolveUrgencyTone(recovery);
  const unclaimed =
    !recovery.assigneeName &&
    !recovery.atWorkshop &&
    recovery.status?.toUpperCase() !== 'RESOLVED';

  return (
    <div
      className={cn(
        'card w-full text-left transition-shadow hover:shadow-md',
        'flex flex-col gap-2 p-4',
        className,
      )}
    >
      {/* Clickable body — a real button cannot wrap the Accept button below
          (nested interactive controls), so the tap target is this region. */}
      <div
        role="button"
        tabIndex={0}
        onClick={onClick}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onClick();
          }
        }}
        className="interactive -m-4 mb-0 flex cursor-pointer flex-col gap-2 p-4 pb-0 active:scale-[0.99]"
      >
      {/* Top row: avatar + identifiers + urgency chip */}
      <div className="flex items-start gap-3">
        {/* Leading avatar */}
        <span
          aria-hidden
          className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full bg-[var(--color-primary)]/15"
        >
          <TruckIcon className="size-[18px] text-[var(--color-primary)]" />
        </span>

        {/* Vehicle + customer */}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="truncate text-sm font-semibold text-charcoal">{title}</span>
            {recovery.incidentType && (
              <StatusBadge
                status={recovery.incidentType}
                size="sm"
              />
            )}
          </div>
          {recovery.detailId && (
            <p className="truncate font-mono text-[11px] tracking-[0.04em] text-neutral-400">
              {recovery.detailId}
            </p>
          )}
          {recovery.vehicleModel && (
            <p className="truncate text-xs text-neutral-500">{recovery.vehicleModel}</p>
          )}
          {recovery.customerName && (
            <p className="truncate text-xs font-medium text-charcoal/80">{recovery.customerName}</p>
          )}
        </div>

        {/* Urgency + severity chips */}
        <div className="flex shrink-0 flex-col items-end gap-1">
          <UrgencyChip recovery={recovery} tone={urgencyTone} />
          <StatusBadge status={recovery.severity} size="sm" />
        </div>
      </div>

      {/* Summary */}
      {recovery.summary && (
        <p className="line-clamp-2 text-xs text-neutral-600">{recovery.summary}</p>
      )}

      {/* Footer: location + time */}
      <div className="flex items-center gap-3 text-[11px] font-mono text-neutral-400">
        {recovery.towRequired && (
          <span className="shrink-0 rounded bg-charcoal px-1.5 py-0.5 text-[9px] font-bold tracking-wide text-white">
            TOW
          </span>
        )}
        {/* Replacement required — the CCE flagged the job as needing a
            replacement vehicle but hasn't assigned one yet. */}
        {recovery.replacementNeeded && (
          <span className="shrink-0 rounded bg-amber-500 px-1.5 py-0.5 text-[9px] font-bold tracking-wide text-white">
            REPL REQUIRED
          </span>
        )}
        {recovery.location && (
          <span className="flex min-w-0 items-center gap-1 truncate">
            <PinIcon className="size-3 shrink-0" aria-hidden />
            <span className="truncate">{recovery.location}</span>
          </span>
        )}
        <span className="ml-auto shrink-0">{formatRelative(recovery.reportedAt)}</span>
      </div>
      </div>

      {/* Week-lead hold banner — PENDED / PEND_REPLACEMENT with the reason.
          Once the CCE assigns the replacement plate, the pend-replacement
          wait flips to a light-blue "Replacement issued" state. */}
      {recovery.holdStatus && (() => {
        const issued =
          recovery.holdStatus === 'PEND_REPLACEMENT' && Boolean(recovery.replacementVehicle);
        return (
          <div
            className={cn(
              'rounded-lg border px-2.5 py-1.5',
              issued ? 'border-sky-200 bg-sky-50' : 'border-amber-200 bg-amber-50',
            )}
          >
            <span
              className={cn(
                'text-[10px] font-bold tracking-wide uppercase',
                issued ? 'text-sky-800' : 'text-amber-800',
              )}
            >
              {issued
                ? 'Replacement issued'
                : recovery.holdStatus === 'PEND_REPLACEMENT'
                  ? 'Pending replacement'
                  : 'Pended'}
            </span>
            {issued ? (
              <p className="mt-0.5 text-[11px] text-sky-700">
                {recovery.replacementVehicle}
                {recovery.holdReason ? ` — ${recovery.holdReason}` : ''}
              </p>
            ) : (
              recovery.holdReason && (
                <p className="mt-0.5 line-clamp-2 text-[11px] text-amber-700">{recovery.holdReason}</p>
              )
            )}
          </div>
        );
      })()}

      {/* Ownership strip: unclaimed pool / mine + lifecycle / taken by other */}
      <div className="-mx-4 -mb-4 mt-1 flex items-center gap-2 border-t border-[var(--color-warm-border)] px-4 py-2">
        {unclaimed ? (
          <>
            <span className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-amber-700 uppercase">
              <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-amber-500" />
              Open pool
            </span>
            {onAccept && (
              <button
                type="button"
                onClick={onAccept}
                disabled={accepting}
                className={cn(
                  'interactive ml-auto rounded-lg bg-[var(--color-primary)] px-3.5 py-1.5 text-xs font-bold text-charcoal',
                  'active:scale-[0.97] disabled:opacity-60',
                )}
              >
                {accepting ? 'Accepting…' : 'Accept Job'}
              </button>
            )}
          </>
        ) : recovery.mine ? (
          <>
            <span className="rounded bg-[var(--color-primary)]/15 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-[var(--color-primary-dark,#b47500)] uppercase">
              Mine
            </span>
            <RecoveryStepper current={recovery.recoveryStatus ?? 'DISPATCHED'} />
          </>
        ) : (
          <span className="truncate text-[11px] text-neutral-500">
            Taken by <span className="font-semibold text-neutral-700">{recovery.assigneeName}</span>
          </span>
        )}
      </div>
    </div>
  );
}

const STEPPER_STEPS = ['DISPATCHED', 'ONSITE', 'RECOVERED'] as const;
const STEPPER_LABELS: Record<(typeof STEPPER_STEPS)[number], string> = {
  DISPATCHED: 'Dispatched',
  ONSITE: 'On site',
  RECOVERED: 'Recovered',
};

/** Compact 3-step lifecycle: Dispatched → On Site → Recovered. */
function RecoveryStepper({ current }: { current: string }) {
  const steps = STEPPER_STEPS;
  const labels = STEPPER_LABELS;
  const idx = Math.max(0, steps.indexOf(current as (typeof steps)[number]));
  return (
    <span className="ml-auto flex items-center gap-1" aria-label={`Status: ${labels[steps[idx]]}`}>
      {steps.map((s, i) => (
        <span key={s} className="flex items-center gap-1">
          {i > 0 && <span aria-hidden className="h-px w-2.5 bg-neutral-300" />}
          <span
            aria-hidden
            className={cn(
              'size-1.5 rounded-full',
              i < idx ? 'bg-emerald-400' : i === idx ? 'bg-[var(--color-primary)]' : 'bg-neutral-300',
            )}
          />
        </span>
      ))}
      <span className="ml-1 text-[10px] font-semibold text-neutral-500">{labels[steps[idx]]}</span>
    </span>
  );
}

// ── Urgency chip ──────────────────────────────────────────────────────────────

type UrgencyTone = 'danger' | 'warning' | 'neutral' | 'success' | 'info';

function resolveUrgencyTone(recovery: RecoveryDto): UrgencyTone {
  if (recovery.status?.toUpperCase() === 'RESOLVED') return 'success';
  // SRT part done, vehicle at the workshop — resolved only once returned.
  if (recovery.atWorkshop) return 'info';
  if (recovery.urgency?.toUpperCase() === 'URGENT') return 'danger';
  return 'warning'; // OPEN / anything else
}

function urgencyLabel(recovery: RecoveryDto): string {
  if (recovery.status?.toUpperCase() === 'RESOLVED') return 'Resolved';
  if (recovery.atWorkshop) return 'Workshop';
  if (recovery.urgency?.toUpperCase() === 'URGENT') return 'URGENT';
  return 'Open';
}

const URGENCY_TONE_CLASSES: Record<UrgencyTone, string> = {
  danger: 'bg-red-100 text-red-700',
  warning: 'bg-amber-100 text-amber-700',
  success: 'bg-emerald-100 text-emerald-700',
  neutral: 'bg-neutral-100 text-neutral-500',
  info: 'bg-sky-100 text-sky-700',
};

function UrgencyChip({ recovery, tone }: { recovery: RecoveryDto; tone: UrgencyTone }) {

  return (
    <span
      className={cn(
        'rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide',
        URGENCY_TONE_CLASSES[tone],
      )}
    >
      {urgencyLabel(recovery)}
    </span>
  );
}

// ── Icon helpers ──────────────────────────────────────────────────────────────

function TruckIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={1.8}
      aria-hidden
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M9 17a2 2 0 11-4 0 2 2 0 014 0zM19 17a2 2 0 11-4 0 2 2 0 014 0z"
      />
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M13 16V6a1 1 0 00-1-1H4a1 1 0 00-1 1v10l1 1h1m8-1V9.5l4 4.5v3M13 16h6M9 17h6"
      />
    </svg>
  );
}

function PinIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={2}
      aria-hidden
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"
      />
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"
      />
    </svg>
  );
}
