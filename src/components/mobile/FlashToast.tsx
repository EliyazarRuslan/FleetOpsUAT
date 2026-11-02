'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useFlashMessage, type FlashMessage } from '@/lib/mobile/flash';
import { CspDiv } from '@/components/security/Csp';


/** Long enough to read a sentence, short enough not to linger on the screen. */
const AUTO_HIDE_MS = 6000;

/**
 * One-shot toast for the screen a form navigates to right after `setFlash`
 * (see `@/lib/mobile/flash`) — currently only "N photo(s) parked for Sync".
 * Mounted once in `(app)/layout.tsx`, right after `OfflineBanner`.
 */
export default function FlashToast() {
  const flash = useFlashMessage();
  // Tracks the exact message object already dismissed (by timeout or by the
  // user), so a later, different flash is not suppressed by a stale flag.
  const [dismissed, setDismissed] = useState<FlashMessage | null>(null);
  const visible = flash !== null && flash !== dismissed;

  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setDismissed(flash), AUTO_HIDE_MS);
    return () => clearTimeout(timer);
  }, [flash]);

  if (!visible || !flash) return null;

  const isWarning = flash.tone === 'warning';

  return (
    <CspDiv
      role="status"
      aria-live="polite"
      className="flex items-center gap-2 border-b border-[var(--color-warm-border)] px-4 py-2 text-xs font-medium"
      style={{
        background: isWarning ? 'var(--status-warning-bg)' : 'var(--color-surface)',
        color: isWarning ? 'var(--status-warning-fg)' : 'var(--color-charcoal)',
      }}
    >
      <span className="flex-1">{flash.message}</span>
      {isWarning && (
        <Link href="/m/sync" className="shrink-0 underline underline-offset-2">
          View
        </Link>
      )}
      <button
        type="button"
        onClick={() => setDismissed(flash)}
        aria-label="Dismiss"
        className="shrink-0 px-1 text-sm leading-none"
      >
        ✕
      </button>
    </CspDiv>
  );
}
