'use client';

import { cn } from '@/lib/utils';
import { drivenLine } from './drivenLine';

const LABEL = 'Driven during service';

/** Km the car did between two stages; a warning when the later reading is lower. A notice, never a gate. */
export default function StageDriven({ earlierKm, laterKm }: { earlierKm: number | null; laterKm: number | null }) {
  const line = drivenLine(earlierKm, laterKm, LABEL);
  if (!line) return null;
  return (
    <p
      role="status"
      className={cn(
        'rounded-md px-3 py-2 text-mobile-support font-semibold tabular-nums',
        line.warn ? 'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]' : 'bg-[var(--color-muted-bg)] text-charcoal',
      )}
    >
      {line.text}
    </p>
  );
}
