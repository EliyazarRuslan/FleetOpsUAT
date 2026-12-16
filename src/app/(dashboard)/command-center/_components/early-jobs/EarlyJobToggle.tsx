'use client';

import { useId } from 'react';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import { cn } from '@/lib/utils';
import { useEarlyJobs, type EarlyJobItem } from '../../_lib/earlyJobs';
import { EarlyJobClosedChip } from './EarlyJobActions';
import EarlyJobReasonDialog from './EarlyJobReasonDialog';
import { useEarlyJobRows } from './useEarlyJobRows';

function switchTitle(canDecide: boolean, tagged: boolean, blocked: string | null): string {
  if (!canDecide) return 'Only Traffic changes the Early Job tag';
  if (blocked) return blocked;
  return tagged ? 'Untag Early Job' : 'Tag Early Job';
}

/** Why the switch is locked: a closed job (Untag lives in the claim note), or Re-tag blocked while untagged. */
function blockedReason(item: EarlyJobItem): string | null {
  if (item.jobClosed) return item.retagBlockedReason ?? 'Job is cancelled or closed';
  return item.state === 'UNTAGGED' ? item.retagBlockedReason : null;
}

/** Same footprint as the switch, so the Job Time row does not shift when it loads. */
const Placeholder = () => (
  <span
    data-testid="early-job-toggle-placeholder"
    aria-hidden
    className="inline-block h-[1.625rem] w-[6.5rem] shrink-0 animate-pulse rounded-md bg-neutral-100"
  />
);

function LoadFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <span role="alert" className="inline-flex items-center gap-1.5 text-2xs text-[var(--status-danger-fg)]">
      Couldn&apos;t load Early Job
      <button
        type="button"
        onClick={onRetry}
        className="interactive rounded font-semibold underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
      >
        Retry
      </button>
    </span>
  );
}

/**
 * "Early Job" switch beside Job Time in the job drawer. On = tagged (any
 * state but UNTAGGED). Traffic flips it (untag / re-tag); it is disabled with
 * the server's reason when the job cannot be tagged, and read-only for
 * everyone else.
 */
export default function EarlyJobToggle({ jobId }: { jobId: string }) {
  const canDecide = useModulePermissions('detailing').canDo('authorize-early-start');
  const query = useEarlyJobs({ jobId });
  const rows = useEarlyJobRows();
  const reasonId = useId();
  if (query.isPending) return <Placeholder />;
  if (query.isError) return canDecide ? <LoadFailed onRetry={() => void query.refetch()} /> : null;
  const data = query.data;
  const item = data.items[0];
  if (!item) return null;
  const tagged = item.state !== 'UNTAGGED';
  const blocked = blockedReason(item);
  const disabled = !canDecide || Boolean(blocked) || rows.isBusy(item);
  return (
    <>
      <button
        type="button"
        role="switch"
        aria-checked={tagged}
        aria-label="Early Job"
        disabled={disabled}
        title={switchTitle(canDecide, tagged, blocked)}
        aria-describedby={blocked ? reasonId : undefined}
        onClick={() => rows.act(item, tagged ? 'UNTAG' : 'RETAG')}
        className={cn(
          // flat-allow: the Early Job switch is a button control
          'interactive inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-1 text-2xs font-semibold',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink',
          disabled
            ? 'disabled:cursor-not-allowed disabled:border-warm-border disabled:bg-disabled-bg disabled:text-disabled-fg'
            : tagged
              ? 'border-[var(--color-primary)] bg-[var(--color-primary-50)] text-[var(--color-primary-dark)]'
              : 'border-neutral-200 bg-surface-raised text-neutral-500',
        )}
      >
        <span aria-hidden className={cn('size-2 rounded-full', disabled ? 'bg-disabled-fg' : tagged ? 'bg-[var(--color-primary)]' : 'bg-neutral-300')} />
        Early Job
        {/* polish-allow:disabled-fade Only the enabled switch softens its On/Off caption. */}
        <span aria-hidden className={cn('font-medium', !disabled && 'opacity-80')}>{tagged ? 'On' : 'Off'}</span>
      </button>
      <EarlyJobClosedChip item={item} />
      {blocked && <span id={reasonId} className="text-2xs text-neutral-500">{blocked}</span>}
      {rows.pending && (
        <EarlyJobReasonDialog pending={rows.pending} amount={data.amount} onConfirm={rows.confirm} onCancel={rows.cancel} />
      )}
    </>
  );
}
