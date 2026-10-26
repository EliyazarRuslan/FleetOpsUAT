'use client';

/**
 * /m: the vehicle the CCR tried to hand out is on accident hold. Field staff
 * cannot override, so the card says what to do instead: keep the vehicle and
 * call the office (the message names the incident).
 */
export default function AccidentHoldBlockedCard({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div role="alert" className="rounded-md border border-[var(--color-danger)]/40 bg-[var(--status-danger-bg)] p-4 text-[var(--status-danger-fg)]">
      <p className="text-base font-semibold">Vehicle on accident hold</p>
      <p className="mt-1 text-sm leading-relaxed">{message}</p>
      <p className="mt-2 text-sm font-semibold">Do not hand this vehicle out. Call the office before you continue.</p>
    </div>
  );
}
