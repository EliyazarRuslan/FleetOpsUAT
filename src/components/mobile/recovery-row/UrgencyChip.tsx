import { cn } from '@/lib/utils';
import type { RecoveryDto } from '@/lib/mobile/types';
import { resolveUrgencyTone, urgencyLabel, type UrgencyTone } from './recoveryRow.helpers';

const URGENCY_TONE_CLASSES: Record<UrgencyTone, string> = {
  danger: 'bg-red-100 text-red-700',
  warning: 'bg-amber-100 text-amber-700',
  success: 'bg-emerald-100 text-emerald-700',
  neutral: 'bg-neutral-100 text-neutral-500',
  info: 'bg-sky-100 text-sky-700',
};

/** Urgency chip: URGENT → danger, OPEN → warning, workshop → info, resolved → success. */
export default function UrgencyChip({ recovery }: { recovery: RecoveryDto }) {
  const tone = resolveUrgencyTone(recovery);
  return (
    <span
      className={cn(
        'rounded-full px-2 py-0.5 text-3xs font-semibold uppercase tracking-wide',
        URGENCY_TONE_CLASSES[tone],
      )}
    >
      {urgencyLabel(recovery)}
    </span>
  );
}
