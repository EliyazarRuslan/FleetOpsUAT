import { cn } from '@/lib/utils';
import type { RecoveryDto } from '@/lib/mobile/types';

/**
 * Week-lead hold banner — PENDED / PEND_REPLACEMENT with the reason. Once the
 * CCE assigns the replacement plate, the pend-replacement wait flips to a
 * "Replacement issued" state. Renders nothing without a hold.
 */
export default function HoldBanner({ recovery }: { recovery: RecoveryDto }) {
  if (!recovery.holdStatus) return null;
  const issued =
    recovery.holdStatus === 'PEND_REPLACEMENT' && Boolean(recovery.replacementVehicle);
  const title = issued
    ? 'Replacement issued'
    : recovery.holdStatus === 'PEND_REPLACEMENT'
      ? 'Pending replacement'
      : 'Pended';
  const detail = issued
    ? `${recovery.replacementVehicle}${recovery.holdReason ? ` — ${recovery.holdReason}` : ''}`
    : recovery.holdReason;
  return (
    <div className={cn('relative z-10 rounded-md px-3 py-2', issued ? 'chip-info' : 'chip-warning')}>
      <p className="m-0 text-mobile-label font-semibold uppercase tracking-label">{title}</p>
      {detail && <p className="m-0 mt-0.5 break-words text-mobile-support">{detail}</p>}
    </div>
  );
}
