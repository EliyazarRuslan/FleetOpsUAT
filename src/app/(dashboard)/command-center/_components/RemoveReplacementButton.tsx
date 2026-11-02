'use client';

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import { useModulePermissions } from '@/hooks/useModulePermissions';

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
  const queryClient = useQueryClient();
  const [armed, setArmed] = useState(false);
  const disarmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Releasing a cover is a vehicle-availability action, not a detailing one.
  const canUnassign = useModulePermissions('vehicle-availability').canDo('unassign-replacement');

  useEffect(() => () => {
    if (disarmTimer.current) clearTimeout(disarmTimer.current);
  }, []);

  const removeMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch('/api/fleet/replacements/unassign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ vehicle: replacementVehicle, releasedStatus: 'Available' }),
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error((errJson as { error?: string }).error || 'Remove failed');
      }
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Remove failed');
      return json;
    },
    onSuccess: () => {
      toast.success(`Removed ${replacementVehicle} — back to Available`);
      queryClient.invalidateQueries({ queryKey: ['detailing'] });
      queryClient.invalidateQueries({ queryKey: ['replacements'] });
      queryClient.invalidateQueries({ queryKey: ['vehicle-availability'] });
      queryClient.invalidateQueries({ queryKey: ['command-center'] });
      queryClient.invalidateQueries({ queryKey: ['replacement-cover'] });
    },
    onError: (err: Error) => {
      toast.error(err.message);
      setArmed(false);
    },
  });

  const handleClick = () => {
    if (!armed) {
      setArmed(true);
      // Auto-disarm so a stray first click doesn't leave a live Remove button.
      disarmTimer.current = setTimeout(() => setArmed(false), 4000);
      return;
    }
    if (disarmTimer.current) clearTimeout(disarmTimer.current);
    removeMutation.mutate();
  };

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        handleClick();
      }}
      disabled={removeMutation.isPending || !canUnassign}
      title={!canUnassign ? 'Not permitted for your role' : armed ? `Click again to release ${replacementVehicle}` : 'Remove replacement vehicle'}
      aria-label={`Remove replacement ${replacementVehicle} from ${sourceVehicleNumber}`}
      className={`interactive inline-flex h-6 shrink-0 items-center gap-1 rounded-md border px-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400/40 disabled:cursor-not-allowed disabled:opacity-50 ${
        armed
          ? 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)] hover:bg-[var(--status-danger-border)]'
          : 'border-neutral-200 bg-surface-raised text-neutral-500 hover:border-[var(--status-danger-border)] hover:text-[var(--status-danger-fg)]'
      }`}
    >
      <svg className="size-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
      </svg>
      {removeMutation.isPending ? 'Removing…' : armed ? 'Remove?' : 'Remove'}
    </button>
  );
}
