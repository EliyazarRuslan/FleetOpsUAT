import { OUTCOME_COPY, type ResolvedOutcome } from '@/lib/recoveries/vehicleOutcome';
import { cn } from '@/lib/utils';
import { OUTCOME_TONE } from './vehicleOutcomeStyle';
import { CspSpan } from '@/components/security/Csp';

/** Compact outcome for list rows: tinted dot + "Sent to workshop · MV Changi". */
export default function VehicleOutcomeChip({ outcome, className }: { outcome: ResolvedOutcome | null; className?: string }) {
  if (!outcome) return null;
  const tone = OUTCOME_TONE[outcome.outcome];
  const title = OUTCOME_COPY[outcome.outcome].title;
  return (
    <span
      className={cn('inline-flex max-w-full items-center gap-1.5 text-xs', className)}
      title={outcome.inferred ? `${title} (inferred from the tow vendor)` : title}
    >
      <CspSpan aria-hidden className="size-1.5 shrink-0 rounded-full" style={{ background: tone.fg }} />
      <span className="truncate">
        <CspSpan className="font-medium" style={{ color: tone.fg }}>{title}</CspSpan>
        {outcome.destination && <span className="text-neutral-500"> · {outcome.destination}</span>}
      </span>
    </span>
  );
}
