'use client';

import { cn } from '@/lib/utils';
import StatusBadge from '@/components/ui/StatusBadge';
import type { RecoveryDto } from '@/lib/mobile/types';
import { isUnclaimed } from './recovery-row/recoveryRow.helpers';
import UrgencyChip from './recovery-row/UrgencyChip';
import HoldBanner from './recovery-row/HoldBanner';
import OwnershipStrip from './recovery-row/OwnershipStrip';
import RecoveryFooter from './recovery-row/RecoveryFooter';
import { TruckIcon } from './recovery-row/icons';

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
  const unclaimed = isUnclaimed(recovery);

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
        className="interactive -mx-4 -mt-4 mb-0 flex cursor-pointer flex-col gap-2 px-4 pb-0 pt-4 active:scale-[0.99]"
      >
      {/* Top row: avatar + identifiers + urgency chip */}
      <div className="flex items-start gap-3">
        {/* Leading avatar */}
        <span
          aria-hidden
          className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full bg-[var(--color-primary)]/15"
        >
          <TruckIcon className="size-[18px] text-[var(--color-primary-accessible)]" />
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
            <p className="truncate font-mono text-2xs tracking-[0.04em] text-neutral-400">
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
          <UrgencyChip recovery={recovery} />
          <StatusBadge status={recovery.severity} size="sm" />
        </div>
      </div>

      {/* Summary */}
      {recovery.summary && (
        <p className="line-clamp-2 text-xs text-neutral-600">{recovery.summary}</p>
      )}

      {/* Footer: location + time */}
      <RecoveryFooter recovery={recovery} />
      </div>

      {/* Week-lead hold banner — PENDED / PEND_REPLACEMENT with the reason. */}
      <HoldBanner recovery={recovery} />

      {/* Ownership strip: unclaimed pool / mine + lifecycle / taken by other */}
      <OwnershipStrip
        recovery={recovery}
        unclaimed={unclaimed}
        onAccept={onAccept}
        accepting={accepting}
      />
    </div>
  );
}
