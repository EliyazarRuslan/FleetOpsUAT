'use client';

import { cn } from '@/lib/utils';
import { statusLabel, statusTone } from '@/lib/status/statusTone';
import { SEMANTIC_TONE_CLASSES, type SemanticTone } from './statusTones';

/* ----------------------------------------------------------------------------
 * StatusBadge — the one status pill.
 *
 * Five tones (neutral / info / success / warning / danger) resolved from the
 * shared map in `src/lib/status/statusTone.ts`. Labels render in sentence
 * case ("Pending CCE", "Short term"), 12px, and never wrap.
 *
 *   - `status`  raw status string → tone + label via the shared map
 *   - `tone`    explicit override (semantic, or a legacy colour alias)
 *   - `size`    'sm' | 'md' (padding only; both 12px)
 *   - `children` free content when `status` is not set
 * -------------------------------------------------------------------------- */

export type { SemanticTone };

/** Legacy colour-named tones, resolved to a semantic tone. */
export type StatusTone = SemanticTone | 'emerald' | 'sky' | 'amber' | 'orange' | 'red' | 'indigo' | 'violet';

const TONE_ALIAS: Record<StatusTone, SemanticTone> = {
  success: 'success',
  warning: 'warning',
  danger: 'danger',
  info: 'info',
  neutral: 'neutral',
  emerald: 'success',
  sky: 'info',
  amber: 'warning',
  orange: 'warning',
  red: 'danger',
  indigo: 'info',
  violet: 'info',
};

const SIZE_CLASSES: Record<'sm' | 'md', string> = {
  sm: 'px-1.5 py-px',
  md: 'px-2 py-0.5',
};

export interface StatusBadgeProps {
  status?: string;
  tone?: StatusTone;
  size?: 'sm' | 'md';
  children?: React.ReactNode;
  className?: string;
}

export default function StatusBadge({ status, tone, size = 'md', children, className }: StatusBadgeProps) {
  const resolvedTone: SemanticTone = tone ? TONE_ALIAS[tone] ?? 'neutral' : statusTone(status);
  const showDot = status != null || tone != null;

  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full text-xs font-medium leading-5',
        SIZE_CLASSES[size],
        SEMANTIC_TONE_CLASSES[resolvedTone],
        className,
      )}
    >
      {showDot && <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />}
      {status != null ? statusLabel(status) : children}
    </span>
  );
}
