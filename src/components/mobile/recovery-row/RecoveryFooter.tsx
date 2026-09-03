import { formatRelative } from '@/lib/mobile/format';
import type { RecoveryDto } from '@/lib/mobile/types';
import { PinIcon } from './icons';

/** Footer: TOW / REPL REQUIRED flags, location with pin icon, relative time. */
export default function RecoveryFooter({ recovery }: { recovery: RecoveryDto }) {
  return (
    <div className="flex items-center gap-3 text-2xs font-mono text-neutral-400">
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
  );
}
