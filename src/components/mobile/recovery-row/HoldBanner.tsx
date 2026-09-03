import { cn } from '@/lib/utils';
import type { RecoveryDto } from '@/lib/mobile/types';

/**
 * Week-lead hold banner — PENDED / PEND_REPLACEMENT with the reason. Once the
 * CCE assigns the replacement plate, the pend-replacement wait flips to a
 * light-blue "Replacement issued" state. Renders nothing without a hold.
 */
export default function HoldBanner({ recovery }: { recovery: RecoveryDto }) {
  if (!recovery.holdStatus) return null;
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
          'text-3xs font-bold tracking-wide uppercase',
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
        <p className="mt-0.5 text-2xs text-sky-700">
          {recovery.replacementVehicle}
          {recovery.holdReason ? ` — ${recovery.holdReason}` : ''}
        </p>
      ) : (
        recovery.holdReason && (
          <p className="mt-0.5 line-clamp-2 text-2xs text-amber-700">{recovery.holdReason}</p>
        )
      )}
    </div>
  );
}
