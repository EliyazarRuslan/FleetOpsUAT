'use client';

import Button from '@/components/ui/Button';
import BacklogSectionShell from '@/components/command-center/backlog/BacklogSectionShell';
import { useCollapsible } from '@/components/command-center/backlog/useCollapsible';
import { EARLY_START_AMOUNT, EARLY_START_CUTOFF } from '@/lib/claims/earlyStart';
import { stateCounts, useEarlyStarts, type EarlyStartItem } from '../../_lib/earlyStarts';
import EarlyStartRow from './EarlyStartRow';
import EarlyStartDeclineDialog from './EarlyStartDeclineDialog';
import { useEarlyStartDecisions } from './useEarlyStartDecisions';

interface EarlyStartsSectionProps {
  /** Board date — visits whose Start falls on this SGT day. */
  date: string;
  /** Holds detailing::authorize-early-start (Traffic only). The section is theirs. */
  canDecide: boolean;
}

function HeaderBadges({ pending, authorized, failed }: { pending: number; authorized: number; failed: boolean }) {
  return (
    <>
      {failed && <span className="chip-danger rounded-full px-2 py-0.5 text-2xs font-semibold">Couldn&apos;t load</span>}
      {pending > 0 && <span className="chip-warning rounded-full px-2 py-0.5 text-2xs font-semibold">{pending} awaiting</span>}
      {authorized > 0 && <span className="chip-success rounded-full px-2 py-0.5 text-2xs font-semibold">{authorized} authorized</span>}
    </>
  );
}

function countLabel(loading: boolean, failed: boolean, n: number): string {
  if (loading) return 'Loading…';
  if (failed) return '—';
  if (n === 0) return 'None today';
  return `${n} visit${n === 1 ? '' : 's'}`;
}

function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm text-[var(--status-danger-fg)]">
      <span>Early starts could not be loaded — {message}</span>
      <Button size="sm" variant="command" onClick={onRetry}>Retry</Button>
    </div>
  );
}

function VisitList({ items, amount, rows }: { items: EarlyStartItem[]; amount: number; rows: ReturnType<typeof useEarlyStartDecisions> }) {
  return (
    <>
      <ul className="divide-y divide-[var(--color-warm-border)]">
        {items.map((item) => (
          <EarlyStartRow
            key={item.key}
            item={item}
            amount={amount}
            canDecide
            busy={rows.isBusy(item)}
            onAuthorize={() => rows.authorize(item)}
            onDecline={() => rows.askDecline(item)}
          />
        ))}
      </ul>
      <p className="border-t border-[var(--color-warm-border)] px-4 py-2 text-2xs text-neutral-500">
        One early-start ${amount} per CCR per day. Authorizing amends the visit&apos;s claim; Finance approves it in Incentives as usual.
      </p>
    </>
  );
}

/**
 * Early starts — CCR visits started before 08:30 on the board's day. Traffic
 * authorizes the $25 (or declines with a reason). Always present for Traffic
 * so it can be found: one collapsed "None today" line on quiet days, an error
 * line with Retry when the list fails, and it opens by itself while anything
 * awaits a decision. Hidden for everyone else.
 */
export default function EarlyStartsSection({ date, canDecide }: EarlyStartsSectionProps) {
  const query = useEarlyStarts({ date }, canDecide);
  const items = query.data?.items ?? [];
  const { pending, authorized } = stateCounts(items);
  const { collapsed, toggle } = useCollapsible(pending === 0, pending);
  const rows = useEarlyStartDecisions();
  if (!canDecide) return null;
  const amount = query.data?.amount ?? EARLY_START_AMOUNT;
  const failed = query.isError;
  const quiet = !query.isLoading && !failed && items.length === 0;
  return (
    <>
      <BacklogSectionShell
        id="early-starts"
        title="Early starts"
        subtitle={`CCR started before ${query.data?.cutoff ?? EARLY_START_CUTOFF} · Traffic authorizes the $${amount}`}
        badges={<HeaderBadges pending={pending} authorized={authorized} failed={failed} />}
        count={countLabel(query.isLoading, failed, items.length)}
        collapsed={collapsed}
        onToggle={toggle}
        empty={quiet ? `No CCR visit on this day started before ${EARLY_START_CUTOFF} and was filed yet.` : null}
      >
        {failed
          ? <LoadError message={query.error instanceof Error ? query.error.message : 'try again'} onRetry={() => void query.refetch()} />
          : <VisitList items={items} amount={amount} rows={rows} />}
      </BacklogSectionShell>
      {rows.declining && (
        <EarlyStartDeclineDialog item={rows.declining} amount={amount} onConfirm={rows.confirmDecline} onCancel={rows.cancelDecline} />
      )}
    </>
  );
}
