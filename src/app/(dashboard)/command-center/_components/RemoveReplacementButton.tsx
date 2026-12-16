'use client';

import { DISABLED_CONTROL } from '@/components/ui/controlStates';
import { useEffect, useRef, useState } from 'react';
import { useRemoveReplacement } from '../_lib/useRemoveReplacement';

interface Props {
  /** Plate of the assigned replacement vehicle to release. */
  replacementVehicle: string;
  /** Plate of the job's own vehicle — for the aria label only. */
  sourceVehicleNumber: string;
}

/**
 * Two-click remove for a wrongly-assigned replacement vehicle. First click
 * arms the button ("Remove?"), second click releases the cover via
 * POST /api/fleet/replacements/unassign — pool row, chain events,
 * availability mirror, and the detailing job all reset server-side.
 */
export default function RemoveReplacementButton({ replacementVehicle, sourceVehicleNumber }: Props) {
  const [armed, setArmed] = useState(false);
  const disarmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { canUnassign, remove, isPending } = useRemoveReplacement(replacementVehicle, () => setArmed(false));

  useEffect(() => () => {
    if (disarmTimer.current) clearTimeout(disarmTimer.current);
  }, []);

  const handleClick = () => {
    if (!armed) {
      setArmed(true);
      // Auto-disarm so a stray first click doesn't leave a live Remove button.
      disarmTimer.current = setTimeout(() => setArmed(false), 4000);
      return;
    }
    if (disarmTimer.current) clearTimeout(disarmTimer.current);
    remove();
  };

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        handleClick();
      }}
      disabled={isPending || !canUnassign}
      title={!canUnassign ? 'Not permitted for your role' : armed ? `Click again to release ${replacementVehicle}` : 'Remove replacement vehicle'}
      aria-label={`Remove replacement ${replacementVehicle} from ${sourceVehicleNumber}`}
      // flat-allow: button
      className={`interactive touch-hit inline-flex h-6 shrink-0 items-center gap-1 rounded-md border px-2 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${DISABLED_CONTROL} ${
        armed
          ? 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)] hover:bg-[var(--status-danger-border)]'
          : 'border-neutral-200 bg-surface-raised text-neutral-500 hover:border-[var(--status-danger-border)] hover:text-[var(--status-danger-fg)]'
      }`}
    >
      <svg className="size-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
      </svg>
      {isPending ? 'Removing…' : armed ? 'Remove?' : 'Remove'}
    </button>
  );
}
