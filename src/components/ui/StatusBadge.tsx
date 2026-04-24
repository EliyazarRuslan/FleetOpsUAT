'use client';

import { cn } from '@/lib/utils';

/* ----------------------------------------------------------------------------
 * StatusBadge — unified to GBCR CRM DESIGN.md §9.
 *
 * Single source of truth for status pill appearance. Every tone resolves to
 * one of five CSS custom properties declared in `globals.css`:
 *   --status-success-*  emerald (Active / Approved / Won / Completed / ...)
 *   --status-warning-*  amber   (Pending / Awaiting / FI Approved / ...)
 *   --status-danger-*   red     (Rejected / Cancelled / Revoked / Failed / ...)
 *   --status-info-*     blue    (Draft / Open / New / In Progress / En Route)
 *   --status-neutral-*  cream + slate-500 (fallback)
 *
 * Public API preserved:
 *   - `status` (string)   auto dot + tone via lookup
 *   - `tone`  (override)  'success' | 'warning' | 'danger' | 'info' | 'neutral'
 *                         plus legacy color aliases ('emerald' | 'sky' | ...)
 *   - `size`              'sm' | 'md' (default 'md')
 *   - `children`          pass-through content when `status` is not set
 *   - `className`         merged onto the pill
 * -------------------------------------------------------------------------- */

export type SemanticTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

/**
 * Legacy color-named tones retained for backwards compatibility with older
 * callers. Resolved to a semantic tone via `TONE_ALIAS` below.
 */
export type StatusTone =
  | SemanticTone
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

const SEMANTIC_TONE_CLASSES: Record<SemanticTone, string> = {
  success: 'bg-[var(--status-success-bg)] text-[var(--status-success-fg)]',
  warning: 'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]',
  danger: 'bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]',
  info: 'bg-[var(--status-info-bg)] text-[var(--status-info-fg)]',
  neutral: 'bg-[var(--status-neutral-bg)] text-[var(--status-neutral-fg)]',
};

/* ----------------------------------------------------------------------------
 * Keyword-driven tone lookup.
 *
 * Keys MUST be uppercase, underscore or space separated, and are matched
 * case-insensitively against the incoming `status`. A status resolves to the
 * first entry whose key appears as a whole token inside the normalized
 * status string. This lets us map both enum values ("PENDING_CCE") and
 * humanized labels ("Pending CCE") without maintaining two tables.
 * -------------------------------------------------------------------------- */
const TONE_KEYWORDS: ReadonlyArray<readonly [string, SemanticTone]> = [
  // success (emerald)
  ['APPROVED', 'success'],
  ['COMPLETED', 'success'],
  ['DELIVERED', 'success'],
  ['READY', 'success'],
  ['WON', 'success'],
  ['ACTIVE', 'success'],
  ['PAID', 'success'],
  ['RESOLVED', 'success'],
  ['DONE', 'success'],
  ['RECOVERED', 'success'],
  ['REDEEMED', 'success'],
  ['HIRED OUT', 'success'],

  // info (blue) — Draft / Open / New / In Progress / En Route (alt)
  ['DRAFT', 'info'],
  ['OPEN', 'info'],
  ['NEW', 'info'],
  ['IN PROGRESS', 'info'],
  ['EN ROUTE', 'info'],
  ['ON SITE', 'info'],
  ['ONSITE', 'info'],
  ['ONGOING', 'info'],
  ['ASSIGNED', 'info'],
  ['CONFIRMED', 'info'],
  ['SENT', 'info'],
  ['SCHEDULED', 'info'],
  ['CHECK IN', 'info'],
  ['REPAIR IN PROGRESS', 'info'],
  ['IN SERVICE', 'info'],
  ['BOOKED', 'info'],
  ['EMPLOYEE', 'info'],
  ['DRIVER', 'info'],
  ['SELF DRIVE', 'info'],
  ['NORMAL', 'info'],

  // warning (amber) — Awaiting / Pending / FI Approved
  ['PENDING CCE', 'warning'],
  ['PENDING QC', 'warning'],
  ['PENDING', 'warning'],
  ['AWAITING', 'warning'],
  ['FI APPROVED', 'warning'],
  ['TO START', 'warning'],
  ['REPORTED', 'warning'],
  ['DISPATCHED', 'warning'],
  ['ADDITIONAL QUOTE', 'warning'],
  ['IDLE', 'warning'],
  ['FREELANCE', 'warning'],
  ['WORKSHOP STAFF', 'warning'],
  ['HIGH', 'warning'],

  // danger (red)
  ['REJECTED', 'danger'],
  ['CANCELLED', 'danger'],
  ['CANCELED', 'danger'],
  ['REVOKED', 'danger'],
  ['LOST', 'danger'],
  ['TERMINATED', 'danger'],
  ['EXPIRED', 'danger'],
  ['FAILED', 'danger'],
  ['ISSUE', 'danger'],
  ['NOT READY', 'danger'],
  ['MISSED', 'danger'],
  ['TOW', 'danger'],
  ['CRITICAL', 'danger'],
];

/** Explicit label overrides for statuses whose Title-Case form needs an
 *  uppercase acronym (CCE, QC) preserved after humanization. */
const LABEL_OVERRIDES: Record<string, string> = {
  PENDING_CCE: 'Pending CCE',
  PENDING_QC: 'Pending QC',
  ADDITIONAL_QUOTE: 'Additional Quote',
  REPAIR_IN_PROGRESS: 'Repair In Progress',
  SELF_DRIVE: 'Self Drive',
  WORKSHOP_STAFF: 'Workshop Staff',
  FI_APPROVED: 'FI Approved',
  HIRED_OUT: 'Hired Out',
  NOT_READY: 'Not Ready',
  IN_SERVICE: 'In Service',
  IN_PROGRESS: 'In Progress',
  EN_ROUTE: 'En Route',
  ON_SITE: 'On Site',
  CHECK_IN: 'Check In',
  TO_START: 'To Start',
};

function normalize(status: string): string {
  return status.trim().replace(/[_\s]+/g, ' ').toUpperCase();
}

function inferTone(status: string): SemanticTone {
  const upper = normalize(status);
  for (const [keyword, tone] of TONE_KEYWORDS) {
    // Whole-token match so "UNASSIGNED" doesn't collide with "ASSIGNED".
    const pattern = new RegExp(`(^|\\s)${keyword}(\\s|$)`);
    if (pattern.test(upper)) return tone;
  }
  return 'neutral';
}

/** True when the input looks already humanized (contains any lowercase). */
function isAlreadyFormatted(status: string): boolean {
  return /[a-z]/.test(status);
}

function toTitleCase(input: string): string {
  return input
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function humanize(status: string): string {
  if (isAlreadyFormatted(status)) return status;
  const keyed = status.trim().toUpperCase().replace(/\s+/g, '_');
  if (LABEL_OVERRIDES[keyed]) return LABEL_OVERRIDES[keyed];
  return toTitleCase(status.replace(/_/g, ' '));
}

/* ----------------------------------------------------------------------------
 * Size scale — per DESIGN.md §9.
 *   md (default): text-[11px] px-2.5 py-1       (rounded-full pill)
 *   sm:           text-[10px] px-2   py-0.5
 * Both share uppercase + 0.06em tracking + font-semibold.
 * -------------------------------------------------------------------------- */
const SIZE_CLASSES: Record<'sm' | 'md', string> = {
  sm: 'text-[10px] px-2 py-0.5',
  md: 'text-[11px] px-2.5 py-1',
};

const DOT_SIZE: Record<'sm' | 'md', string> = {
  sm: 'w-1.5 h-1.5',
  md: 'w-2 h-2',
};

/* ----------------------------------------------------------------------------
 * Legacy re-exports kept for any caller that imported them directly.
 * -------------------------------------------------------------------------- */
export const TONE_CLASSES = SEMANTIC_TONE_CLASSES;
export const defaultStatusConfig = { tone: 'neutral' as const };
export const statusConfig: Record<string, { tone: SemanticTone }> = Object.fromEntries(
  TONE_KEYWORDS.map(([k, v]) => [k, { tone: v }]),
);

export interface StatusBadgeProps {
  /** Auto-render a known status string with a dot + tone inferred via lookup. */
  status?: string;
  /** Explicit semantic tone, or legacy color alias. Wins over inferred tone. */
  tone?: StatusTone;
  size?: 'sm' | 'md';
  children?: React.ReactNode;
  className?: string;
}

export default function StatusBadge({
  status,
  tone,
  size = 'md',
  children,
  className,
}: StatusBadgeProps) {
  const resolvedTone: SemanticTone = tone
    ? TONE_ALIAS[tone] ?? 'neutral'
    : status != null
      ? inferTone(status)
      : 'neutral';

  const showDot = status != null || tone != null;
  const content = status != null ? humanize(status) : children;

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full font-semibold uppercase tracking-[0.06em]',
        SIZE_CLASSES[size],
        SEMANTIC_TONE_CLASSES[resolvedTone],
        className,
      )}
    >
      {showDot && (
        <span
          aria-hidden="true"
          className={cn('rounded-full bg-current', DOT_SIZE[size])}
        />
      )}
      {content}
    </span>
  );
}
