'use client';

import { useSocketStatus, type SocketStatus } from '@/hooks/useSocketStatus';

const LABEL: Record<SocketStatus, string> = {
  connecting: 'Connecting…',
  connected: 'Live',
  reconnecting: 'Reconnecting…',
  offline: 'Offline',
};

/** Real Socket.io state so ops staff can trust the screen is live. */
export function LiveStatusPill() {
  const status = useSocketStatus();
  return (
    <span
      role="status"
      aria-live={status === 'connected' || status === 'offline' ? 'polite' : 'off'}
      data-status={status}
      className="group hidden shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-2xs font-semibold md:inline-flex bg-[var(--status-neutral-bg)] text-[var(--status-neutral-fg)] data-[status=connected]:bg-[var(--status-success-bg)] data-[status=connected]:text-[var(--status-success-fg)] data-[status=connecting]:bg-[var(--status-warning-bg)] data-[status=connecting]:text-[var(--status-warning-fg)] data-[status=reconnecting]:bg-[var(--status-warning-bg)] data-[status=reconnecting]:text-[var(--status-warning-fg)]"
    >
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current group-data-[status=connected]:animate-pulse motion-reduce:animate-none" />
      {LABEL[status]}
    </span>
  );
}
