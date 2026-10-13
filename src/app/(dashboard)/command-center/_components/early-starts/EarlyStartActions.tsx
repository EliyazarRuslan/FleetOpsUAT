'use client';

import Button from '@/components/ui/Button';
import type { EarlyStartItem } from '../../_lib/earlyStarts';

interface EarlyStartActionsProps {
  item: EarlyStartItem;
  amount: number;
  /** Holds detailing::authorize-early-start — otherwise the state reads only. */
  canDecide: boolean;
  busy: boolean;
  onAuthorize: () => void;
  onDecline: () => void;
}

function StateLine({ item }: { item: EarlyStartItem }) {
  if (item.state === 'AUTHORIZED') {
    return (
      <span className="chip-success inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-2xs font-semibold">
        <svg className="size-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden><path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" /></svg>
        Authorized{item.decidedBy ? ` · ${item.decidedBy}` : ''}
      </span>
    );
  }
  if (item.state === 'DECLINED') {
    return (
      <span className="inline-flex max-w-[16rem] items-center gap-1 truncate rounded-full border border-[var(--color-warm-border)] bg-[var(--status-neutral-bg)] px-2 py-0.5 text-2xs font-semibold text-[var(--status-neutral-fg)]" title={item.note ?? undefined}>
        Declined{item.note ? ` · ${item.note}` : ''}
      </span>
    );
  }
  return <span className="chip-warning rounded-full px-2 py-0.5 text-2xs font-semibold">Awaiting Traffic</span>;
}

/** State chip plus the Traffic controls that fit it: Authorize / Decline, Withdraw, or Reconsider. */
export default function EarlyStartActions({ item, amount, canDecide, busy, onAuthorize, onDecline }: EarlyStartActionsProps) {
  const label = `$${amount}`;
  const plate = item.vehicleNumber ?? item.jobRef ?? 'visit';
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <StateLine item={item} />
      {canDecide && item.state === 'PENDING' && (
        <>
          <Button size="sm" variant="command" disabled={busy} onClick={onDecline} aria-label={`Decline early-start ${label} for ${plate}`}>Decline</Button>
          <Button size="sm" variant="primary" loading={busy} onClick={onAuthorize} aria-label={`Authorize early-start ${label} for ${plate}`}>Authorize {label}</Button>
        </>
      )}
      {canDecide && item.state === 'AUTHORIZED' && (
        <Button size="sm" variant="ghost" disabled={busy} onClick={onDecline} title="Remove the $25 — amends the claim (a Finance delta if it was already approved)">Withdraw</Button>
      )}
      {canDecide && item.state === 'DECLINED' && (
        <Button size="sm" variant="command" loading={busy} onClick={onAuthorize}>Authorize {label}</Button>
      )}
    </div>
  );
}
