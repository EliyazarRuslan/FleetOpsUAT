'use client';

import { cn } from '@/lib/utils';
import { statusLabel, statusTone } from '@/lib/status/statusTone';
import { MUTED_TONE_CLASS, SEMANTIC_TONE_CLASSES, type SemanticTone } from './statusTones';

/* ----------------------------------------------------------------------------
 * StatusBadge — the one status pill.
 *
 * Design system v2: a rounded pill with a dot, 12px sentence-case label that
 * never wraps. Six tones — the five of the shared map in
 * `src/lib/status/statusTone.ts` (neutral / info / success / warning /
 * danger) plus `muted` (closed / inactive) as an explicit tone.
 *
 *   - `status`  raw status string → tone + label via the shared map
 *   - `tone`    explicit override (semantic, or a legacy colour alias)
 *   - `size`    'sm' | 'md' (padding only; both 12px)
 *   - `children` free content when `status` is not set
 * -------------------------------------------------------------------------- */

export type { SemanticTone };

/** Legacy colour-named tones, resolved to a semantic tone. */
export type StatusTone = SemanticTone | 'muted' | 'emerald' | 'sky' | 'amber' | 'orange' | 'red' | 'indigo' | 'violet';

type BadgeTone = SemanticTone | 'muted';

const TONE_CLASSES: Record<BadgeTone, string> = { ...SEMANTIC_TONE_CLASSES, muted: MUTED_TONE_CLASS };

const TONE_ALIAS: Record<StatusTone, BadgeTone> = {
  success: 'success',
  warning: 'warning',
  danger: 'danger',
  info: 'info',
  neutral: 'neutral',
  muted: 'muted',
  emerald: 'success',
  sky: 'info',
  amber: 'warning',
  orange: 'warning',
  red: 'danger',
  indigo: 'info',
  violet: 'info',
};

const SIZE_CLASSES: Record<'sm' | 'md', string> = {
  sm: 'min-h-5 px-2 py-0.5',
  md: 'min-h-[22px] px-2 py-[3px]',
};

export interface StatusBadgeProps {
  status?: string;
  tone?: StatusTone;
  size?: 'sm' | 'md';
  children?: React.ReactNode;
  className?: string;
}

export default function StatusBadge({ status, tone, size = 'md', children, className }: StatusBadgeProps) {
  const resolvedTone: BadgeTone = tone ? TONE_ALIAS[tone] ?? 'neutral' : statusTone(status);
  const showDot = status != null || tone != null;

  return (
    <span
      data-pill
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full text-xs font-medium leading-4',
        SIZE_CLASSES[size],
        TONE_CLASSES[resolvedTone],
        className,
      )}
    >
      {showDot && <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-current" />}
      {status != null ? statusLabel(status) : children}
    </span>
  );
}
