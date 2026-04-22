'use client';

import { cn } from '@/lib/utils';

/* ----------------------------------------------------------------------------
 * Semantic tones — single source of truth. Backed by CSS custom properties
 * defined in globals.css (`--status-*-bg` / `--status-*-fg`). Any new status
 * color must map to one of these five tones; color-specific aliases below
 * exist only to preserve backwards compatibility with existing callers.
 * -------------------------------------------------------------------------- */
export type SemanticTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

const SEMANTIC_TONE_CLASSES: Record<SemanticTone, string> = {
  success: 'bg-[var(--status-success-bg)] text-[var(--status-success-fg)]',
  warning: 'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]',
  danger: 'bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]',
  info: 'bg-[var(--status-info-bg)] text-[var(--status-info-fg)]',
  neutral: 'bg-[var(--status-neutral-bg)] text-[var(--status-neutral-fg)]',
};

/* ----------------------------------------------------------------------------
 * Backwards-compatible tone aliases. Older callers pass color-named tones
 * (`emerald | sky | amber | ...`); we fold them onto the five semantic tones
 * so the rendered palette is consistent without breaking the public API.
 * -------------------------------------------------------------------------- */
export type StatusTone =
  | SemanticTone
  // legacy color-named aliases
  | 'emerald'
  | 'sky'
  | 'amber'
  | 'orange'
  | 'red'
  | 'indigo'
  | 'violet';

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

/* ----------------------------------------------------------------------------
 * `status` → semantic tone mapping. Replaces the previous scattered
 * bg/text/dot config object. Unknown statuses fall back to `neutral`.
 * -------------------------------------------------------------------------- */
const STATUS_TONE_MAP: Record<string, SemanticTone> = {
  'HIRED OUT': 'success',
  'NOT READY': 'danger',
  'IDLE': 'warning',
  'BOOKED': 'info',
  'IN SERVICE': 'info',
  'DECOMMISSIONED': 'neutral',
  'ACTIVE': 'success',
  'PENDING': 'warning',
  'CONFIRMED': 'info',
  'COMPLETED': 'neutral',
  'CANCELLED': 'danger',
  'REPORTED': 'warning',
  'ASSIGNED': 'info',
  'EN ROUTE': 'info',
  'ON SITE': 'info',
  'RESOLVED': 'success',
  'DRAFT': 'neutral',
  'SENT': 'info',
  'APPROVED': 'success',
  'REJECTED': 'danger',
  'EXPIRED': 'neutral',
  'PENDING_CCE': 'warning',
  'PAID': 'success',
  'REDEEMED': 'success',
};

const PULSING_STATUSES = new Set(['ACTIVE', 'HIRED OUT']);

/* ----------------------------------------------------------------------------
 * Pill size scale — aligned with the design-system height tokens.
 *   sm: 20px tall, padding 2 (8px),   text-xs
 *   md: 24px tall, padding 2.5 (10px), text-xs
 * -------------------------------------------------------------------------- */
const SIZE_CLASSES: Record<'sm' | 'md', string> = {
  sm: 'h-5 px-2 text-xs',
  md: 'h-6 px-2.5 text-xs',
};

const DOT_SIZE: Record<'sm' | 'md', string> = {
  sm: 'w-1.5 h-1.5',
  md: 'w-2 h-2',
};

/* ----------------------------------------------------------------------------
 * Public re-exports kept for backwards compatibility with callers that
 * imported `statusConfig`, `defaultStatusConfig`, or `TONE_CLASSES` directly.
 * These now resolve to semantic tones under the hood.
 * -------------------------------------------------------------------------- */
export const statusConfig: Record<string, { tone: SemanticTone }> = Object.fromEntries(
  Object.entries(STATUS_TONE_MAP).map(([k, v]) => [k, { tone: v }]),
);
export const defaultStatusConfig = { tone: 'neutral' as const };
export const TONE_CLASSES = SEMANTIC_TONE_CLASSES;

export interface StatusBadgeProps {
  /** Auto-render a known status string with a dot + semantic tone. */
  status?: string;
  /** Explicit semantic tone (preferred) or legacy color alias. */
  tone?: StatusTone;
  size?: 'sm' | 'md';
  children?: React.ReactNode;
  className?: string;
}

export default function StatusBadge({
  status,
  tone = 'neutral',
  size = 'md',
  children,
  className,
}: StatusBadgeProps) {
  // status-driven mode: auto dot + tone lookup
  if (status != null) {
    const semanticTone = STATUS_TONE_MAP[status] ?? 'neutral';
    return (
      <span
        className={cn(
          'inline-flex items-center gap-2 rounded-full font-semibold uppercase tracking-wider',
          SIZE_CLASSES[size],
          SEMANTIC_TONE_CLASSES[semanticTone],
          className,
        )}
      >
        <span
          className={cn(
            'rounded-full bg-current opacity-70',
            DOT_SIZE[size],
            PULSING_STATUSES.has(status) && 'pulse-dot',
          )}
        />
        {status}
      </span>
    );
  }

  // tone + children mode
  const semanticTone = TONE_ALIAS[tone] ?? 'neutral';
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full font-semibold',
        SIZE_CLASSES[size],
        SEMANTIC_TONE_CLASSES[semanticTone],
        className,
      )}
    >
      {children}
    </span>
  );
}
