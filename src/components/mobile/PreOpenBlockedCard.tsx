'use client';

/**
 * /m: the vehicle the CCR tried to hand out (or mark Delivered) has no valid
 * pre-open QC sign-off and the office runs in block mode. Field staff cannot
 * override, so the card says what to do instead: keep the vehicle and call
 * the office. Cloned from AccidentHoldBlockedCard, on status tokens.
 */
export default function PreOpenBlockedCard({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className="rounded-md border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] p-4 text-[var(--status-danger-fg)]"
    >
      <p className="text-base font-semibold">Pre-open QC not signed off</p>
      <p className="mt-1 text-sm leading-relaxed">{message}</p>
      <p className="mt-2 text-sm font-semibold">Do not hand this vehicle out. Call the office before you continue.</p>
    </div>
  );
}

/**
 * /m: warn mode — the hand-out went through without a QC sign-off. A polite
 * status line (not an alert): nothing for the CCR to fix.
 */
export function PreOpenWarningNotice({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p
      role="status"
      className="rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-3 py-2 text-sm font-medium text-[var(--status-warning-fg)]"
    >
      {message}
    </p>
  );
}
