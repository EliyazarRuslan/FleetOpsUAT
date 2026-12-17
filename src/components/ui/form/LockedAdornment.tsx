import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function LockedAdornment({ multiline = false }: { multiline?: boolean }) {
  return (
    <span
      data-locked-adornment
      className={cn(
        'pointer-events-none absolute hidden text-neutral-500 @min-[96px]:block',
        multiline ? 'right-5 top-3' : 'right-3 top-1/2 -translate-y-1/2',
      )}
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <rect x="4" y="10" width="16" height="11" rx="2" />
        <path d="M7 10V7a5 5 0 0 1 10 0v3M12 14v3" />
      </svg>
    </span>
  );
}

// Containment belongs on the out-of-flow overlay so the field still sizes its parent.
export function LockedOverlay({ multiline }: { multiline?: boolean }) {
  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-0 @container">
      <LockedAdornment multiline={multiline} />
    </span>
  );
}

interface FieldShellProps {
  locked?: boolean;
  multiline?: boolean;
  children: ReactNode;
}

/** Keep the same control mounted when it becomes read-only or editable. */
export function FieldShell({ locked, multiline, children }: FieldShellProps) {
  return (
    <div data-locked={locked || undefined} className={locked ? 'relative flex w-full flex-col' : 'contents'}>
      {children}
      {locked && <LockedOverlay multiline={multiline} />}
    </div>
  );
}
