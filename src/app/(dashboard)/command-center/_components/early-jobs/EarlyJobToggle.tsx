'use client';

import { useModulePermissions } from '@/hooks/useModulePermissions';
import { cn } from '@/lib/utils';
import { useEarlyJobs, type EarlyJobItem } from '../../_lib/earlyJobs';
import EarlyJobReasonDialog from './EarlyJobReasonDialog';
import { useEarlyJobRows } from './useEarlyJobRows';

function switchTitle(canDecide: boolean, tagged: boolean, blocked: string | null): string {
  if (!canDecide) return 'Only Traffic changes the Early Job tag';
  if (blocked) return blocked;
  return tagged ? 'Untag Early Job' : 'Tag Early Job';
}

/** Re-tag is blocked (Job Time, closed job, recovery lane) — only matters while untagged. */
const blockedReason = (item: EarlyJobItem): string | null =>
  item.state === 'UNTAGGED' ? item.retagBlockedReason : null;

/**
 * "Early Job" switch beside Job Time in the job drawer. On = tagged (any
 * state but UNTAGGED). Traffic flips it (untag / re-tag); it is disabled with
 * the server's reason when the job cannot be tagged, and read-only for
 * everyone else.
 */
export default function EarlyJobToggle({ jobId }: { jobId: string }) {
  const canDecide = useModulePermissions('detailing').canDo('authorize-early-start');
  const { data } = useEarlyJobs({ jobId });
  const rows = useEarlyJobRows();
  const item = data?.items[0];
  if (!data || !item) return null;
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
        onClick={() => rows.act(item, tagged ? 'UNTAG' : 'RETAG')}
        className={cn(
          'interactive inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-1 text-2xs font-semibold',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal',
          'disabled:cursor-not-allowed disabled:opacity-60',
          tagged
            ? 'border-[var(--color-primary)] bg-[var(--color-primary-50)] text-[var(--color-primary-dark)]'
            : 'border-neutral-200 bg-white text-neutral-500',
        )}
      >
        <span aria-hidden className={cn('size-2 rounded-full', tagged ? 'bg-[var(--color-primary)]' : 'bg-neutral-300')} />
        Early Job
        <span aria-hidden className="font-medium opacity-80">{tagged ? 'On' : 'Off'}</span>
      </button>
      {blocked && <span className="text-2xs text-neutral-500">{blocked}</span>}
      {rows.pending && (
        <EarlyJobReasonDialog pending={rows.pending} amount={data.amount} onConfirm={rows.confirm} onCancel={rows.cancel} />
      )}
    </>
  );
}
