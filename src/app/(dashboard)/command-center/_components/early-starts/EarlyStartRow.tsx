'use client';

import { cn } from '@/lib/utils';
import { sgTime, type EarlyStartItem } from '../../_lib/earlyStarts';
import EarlyStartActions from './EarlyStartActions';

interface EarlyStartRowProps {
  item: EarlyStartItem;
  amount: number;
  canDecide: boolean;
  busy: boolean;
  onAuthorize: () => void;
  onDecline: () => void;
  /** Hide the job context (already shown by the job card it sits in). */
  compact?: boolean;
}

const visitRef = (i: EarlyStartItem) =>
  i.jobRef ? `${i.jobRef}${i.visitSeq ? `-${String(i.visitSeq).padStart(2, '0')}` : ''}` : null;

/**
 * One early-start visit: the Start time leads (it is what Traffic judges),
 * with how early it was, then who and where, then the decision controls.
 */
export default function EarlyStartRow({ item, amount, canDecide, busy, onAuthorize, onDecline, compact = false }: EarlyStartRowProps) {
  return (
    <li className={cn('grid grid-cols-[4.25rem_minmax(0,1fr)] items-start gap-x-3 gap-y-2 px-4 py-3 sm:grid-cols-[4.25rem_minmax(0,1fr)_auto] sm:items-center', item.state === 'PENDING' && 'bg-[color-mix(in_srgb,var(--status-warning-bg)_35%,white)]')}>
      <div className="flex flex-col">
        <span className="text-lg font-semibold leading-none tabular-nums text-charcoal">{sgTime(item.startedAt)}</span>
        <span className="mt-1 text-2xs font-medium tabular-nums text-[var(--status-warning-fg)]">{item.minutesEarly} min early</span>
      </div>
      <div className="min-w-0">
        <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
          <span className="font-semibold text-charcoal">{item.ccrName ?? item.ccrEmail ?? 'CCR'}</span>
          {!compact && <span className="font-medium tabular-nums text-neutral-700">{item.vehicleNumber}</span>}
          {!compact && visitRef(item) && <span className="font-mono text-xs text-neutral-500">{visitRef(item)}</span>}
          {item.requestedByCcr && (
            <span className="rounded-sm bg-[var(--status-info-bg)] px-1.5 py-px text-3xs font-bold uppercase tracking-label text-[var(--status-info-fg)]">Requested by CCR</span>
          )}
        </p>
        <p className="truncate text-xs text-neutral-500">
          {[item.workshop, item.scope, item.completedAt ? `completed ${sgTime(item.completedAt)}` : null].filter(Boolean).join(' · ') || '—'}
        </p>
      </div>
      <div className="col-span-2 sm:col-span-1">
        <EarlyStartActions item={item} amount={amount} canDecide={canDecide} busy={busy} onAuthorize={onAuthorize} onDecline={onDecline} />
      </div>
    </li>
  );
}
