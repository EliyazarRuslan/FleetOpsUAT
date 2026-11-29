'use client';

import Link from 'next/link';
import { cn } from '@/lib/utils';
import { cn as cspCn } from '@/lib/utils';


/** Shared shell for the amber, attention, and synced bars — in flow at the
 *  top of the shell, so it pushes the screen down instead of covering the header. */
export const BANNER_CLS =
  'relative z-40 flex shrink-0 items-center justify-center gap-2 px-4 py-1.5 text-center text-xs font-medium';

/** Inline action inside the banner — sized to stay tappable in the thin bar. */
export const BANNER_ACTION_CLS =
  'inline-flex min-h-[44px] items-center rounded-md px-2.5 text-mobile-label font-semibold disabled:opacity-40';

interface AmberBarProps {
  label: string;
  pending: number;
  online: boolean;
  busy: boolean;
  onRetry: () => void;
}

export function AmberBar({ label, pending, online, busy, onRetry }: AmberBarProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cspCn(BANNER_CLS, 'csp-static-5dd1ce77f857')}

    >
      <span
        aria-hidden
        className="inline-block h-1.5 w-1.5 shrink-0 rounded-full csp-static-aa7dc8fd972d"

      />
      {pending > 0 ? (
        <Link href="/m/sync" aria-label="Open sync screen" className="underline underline-offset-2">
          {label}
        </Link>
      ) : (
        <span>{label}</span>
      )}
      {pending > 0 && (
        <span className="ml-1 flex items-center gap-1">
          <button
            type="button"
            onClick={onRetry}
            disabled={busy || !online}
            className={cn(BANNER_ACTION_CLS, 'border border-current')}
          >
            {busy ? '…' : 'Retry now'}
          </button>
          <Link
            href="/m/sync"
            aria-label="Review submissions"
            className={cn(BANNER_ACTION_CLS, 'underline')}
          >
            Review
          </Link>
        </span>
      )}
    </div>
  );
}

interface AttentionBarProps {
  failed: number;
}

export function AttentionBar({ failed }: AttentionBarProps) {
  const label = `${failed} ${failed === 1 ? 'item needs' : 'items need'} attention`;

  return (
    <div
      role="status"
      aria-live="polite"
      className={cspCn(cn(BANNER_CLS, 'border-b border-[var(--color-warm-border)] text-neutral-700'), 'csp-static-ff8632418916')}

    >
      <span aria-hidden className="inline-block h-1.5 w-1.5 shrink-0 rounded-xs bg-neutral-400" />
      <Link href="/m/sync" aria-label="Open sync screen" className="underline underline-offset-2">
        {label}
      </Link>
      <span className="ml-1 flex items-center gap-1">
        <Link
          href="/m/sync"
          aria-label="Review submissions"
          className={cn(BANNER_ACTION_CLS, 'underline')}
        >
          Review
        </Link>
      </span>
    </div>
  );
}

export function SyncedBar() {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cspCn(BANNER_CLS, 'csp-static-db8ee4fbb46b')}

    >
      <span
        aria-hidden
        className="inline-block h-1.5 w-1.5 shrink-0 rounded-full csp-static-c4f3e51ffd0e"

      />
      Synced
    </div>
  );
}
