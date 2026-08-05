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
export default function RecoveryRow({ recovery, onClick, className }: RecoveryRowProps) {
  const title = recovery.vehiclePlate || recovery.vehicleNumber;
  const urgencyTone = resolveUrgencyTone(recovery);

  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'card w-full text-left transition-shadow hover:shadow-md active:scale-[0.99]',
        'flex flex-col gap-2 p-4',
        className,
      )}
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
        {recovery.location && (
          <span className="flex min-w-0 items-center gap-1 truncate">
            <PinIcon className="size-3 shrink-0" aria-hidden />
            <span className="truncate">{recovery.location}</span>
          </span>
        )}
        <span className="ml-auto shrink-0">{formatRelative(recovery.reportedAt)}</span>
      </div>
    </button>
  );
}

// ── Urgency chip ──────────────────────────────────────────────────────────────

type UrgencyTone = 'danger' | 'warning' | 'neutral' | 'success';

function resolveUrgencyTone(recovery: RecoveryDto): UrgencyTone {
  if (recovery.status?.toUpperCase() === 'RESOLVED') return 'success';
  if (recovery.urgency?.toUpperCase() === 'URGENT') return 'danger';
  return 'warning'; // OPEN / anything else
}

function urgencyLabel(recovery: RecoveryDto): string {
  if (recovery.status?.toUpperCase() === 'RESOLVED') return 'Resolved';
  if (recovery.urgency?.toUpperCase() === 'URGENT') return 'URGENT';
  return 'Open';
}

const URGENCY_TONE_CLASSES: Record<UrgencyTone, string> = {
  danger: 'bg-red-100 text-red-700',
  warning: 'bg-amber-100 text-amber-700',
  success: 'bg-emerald-100 text-emerald-700',
  neutral: 'bg-neutral-100 text-neutral-500',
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
