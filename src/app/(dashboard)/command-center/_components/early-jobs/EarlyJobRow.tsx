'use client';

import { cn } from '@/lib/utils';
import { fmtSgTime } from '@/lib/sgTime';
import type { EarlyJobAction } from '@/lib/claims/earlyStart';
import type { EarlyJobItem } from '../../_lib/earlyJobs';
import EarlyJobActions from './EarlyJobActions';

interface EarlyJobRowProps {
  item: EarlyJobItem;
  amount: number;
  canDecide: boolean;
  busy: boolean;
  onAction: (action: EarlyJobAction) => void;
  /** Hide the job context (already shown by the job card it sits in). */
  compact?: boolean;
}

const departText = (item: EarlyJobItem): string =>
  item.departedAt
    ? `Depart ${fmtSgTime(item.departedAt)}${item.departLabel ? ` · ${item.departLabel}` : ''}`
    : 'Not departed yet';

const Sep = () => <span aria-hidden className="text-neutral-300">·</span>;

/** Depart verdict, the phone's own time for an offline tap (so Traffic can judge a restore), then Start. */
function Movement({ item }: { item: EarlyJobItem }) {
  return (
    <p className="flex flex-wrap items-baseline gap-x-1.5 text-xs text-neutral-500">
      <span>{departText(item)}</span>
      {item.departReportedAt && (
        <>
          <Sep />
          <span className="font-medium text-[var(--status-warning-fg)]">phone says {fmtSgTime(item.departReportedAt)}</span>
        </>
      )}
      {item.startedAt && (
        <>
          <Sep />
          <span>Start {fmtSgTime(item.startedAt)}</span>
        </>
      )}
    </p>
  );
}

/**
 * One Early Job: Job Time leads (what the office tagged on), then who and
 * the Depart verdict against 08:30, then the state chip and Traffic controls.
 */
export default function EarlyJobRow({ item, amount, canDecide, busy, onAction, compact = false }: EarlyJobRowProps) {
  const who = item.ccrName ?? item.ccrEmail;
  return (
    <li className={cn(
      'grid grid-cols-[4.25rem_minmax(0,1fr)] items-start gap-x-3 gap-y-2 px-4 py-3 sm:grid-cols-[4.25rem_minmax(0,1fr)_auto] sm:items-center',
      item.state === 'LATE' && 'bg-[color-mix(in_srgb,var(--status-warning-bg)_35%,var(--color-surface-raised))]',
    )}>
      <div className="flex flex-col">
        <span className="text-lg font-semibold leading-none tabular-nums text-ink">{item.jobTime ?? '—'}</span>
        <span className="mt-1 text-2xs font-medium uppercase tracking-label text-neutral-500">Job Time</span>
      </div>
      <div className="min-w-0">
        <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
          <span className={cn('font-semibold', who ? 'text-ink' : 'text-neutral-400')}>{who ?? 'Unassigned'}</span>
          {!compact && <span className="font-medium tabular-nums text-neutral-700">{item.vehicleNumber}</span>}
          {!compact && item.jobRef && <span className="font-mono text-xs text-neutral-500">{item.jobRef}</span>}
        </p>
        <Movement item={item} />
      </div>
      <div className="col-span-2 sm:col-span-1">
        <EarlyJobActions item={item} amount={amount} canDecide={canDecide} busy={busy} onAction={onAction} />
      </div>
    </li>
  );
}
