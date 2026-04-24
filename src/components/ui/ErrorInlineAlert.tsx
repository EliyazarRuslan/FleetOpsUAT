'use client';

import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

type Tone = 'danger' | 'warning' | 'info';

interface ErrorInlineAlertProps {
  /** Message body — string or custom node. */
  message: ReactNode;
  /** Leading icon. Defaults to a warning triangle matching the tone. */
  icon?: ReactNode;
  /** Optional trailing action (typically a `<button>Retry</button>`). */
  action?: ReactNode;
  /** Visual tone. Defaults to `danger`. */
  tone?: Tone;
  className?: string;
}

const TONE_CLASSES: Record<Tone, string> = {
  danger:
    'border-[color-mix(in_oklab,var(--status-danger-fg)_22%,transparent)] ' +
    'bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]',
  warning:
    'border-[color-mix(in_oklab,var(--status-warning-fg)_22%,transparent)] ' +
    'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]',
  info:
    'border-[color-mix(in_oklab,var(--status-info-fg)_22%,transparent)] ' +
    'bg-[var(--status-info-bg)] text-[var(--status-info-fg)]',
};

function DefaultIcon() {
  return (
    <svg
      className="h-3.5 w-3.5 shrink-0"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={1.8}
      aria-hidden="true"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z"
      />
    </svg>
  );
}

/**
 * Compact inline alert used at toolbar/page-local scope (non-blocking). Use
 * this in preference to bespoke red pills so tone + a11y stay consistent.
 */
export default function ErrorInlineAlert({
  message,
  icon,
  action,
  tone = 'danger',
  className,
}: ErrorInlineAlertProps) {
  return (
    <div
      role="alert"
      className={cn(
        'inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm',
        TONE_CLASSES[tone],
        className,
      )}
    >
      <span className="flex shrink-0 items-center" aria-hidden={icon === undefined ? 'true' : undefined}>
        {icon ?? <DefaultIcon />}
      </span>
      <span className="flex-1">{message}</span>
      {action != null && <span className="ml-auto flex shrink-0 items-center">{action}</span>}
    </div>
  );
}
