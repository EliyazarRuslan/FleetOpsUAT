'use client';

import BacklogSectionShell from '@/components/command-center/backlog/BacklogSectionShell';
import { useCollapsible } from '@/components/command-center/backlog/useCollapsible';
import { stateCounts, useEarlyStarts } from '../../_lib/earlyStarts';
import EarlyStartRow from './EarlyStartRow';
import EarlyStartDeclineDialog from './EarlyStartDeclineDialog';
import { useEarlyStartDecisions } from './useEarlyStartDecisions';

interface EarlyStartsSectionProps {
  /** Board date — visits whose Start falls on this SGT day. */
  date: string;
  /** Holds detailing::authorize-early-start (Traffic). The section is theirs. */
  canDecide: boolean;
}

/**
 * Early starts — CCR visits started before 08:30 on the board's day. Traffic
 * authorizes the $25 (or declines with a reason). Hidden for everyone else and
 * on days with none; opens by itself while anything is awaiting Traffic.
 */
export default function EarlyStartsSection({ date, canDecide }: EarlyStartsSectionProps) {
  const { data } = useEarlyStarts({ date }, canDecide);
  const items = data?.items ?? [];
  const { pending, authorized } = stateCounts(items);
  const { collapsed, toggle } = useCollapsible(pending === 0, pending);
  const rows = useEarlyStartDecisions();
  if (!canDecide || !data || items.length === 0) return null;
  const amount = data.amount;
  return (
    <>
      <BacklogSectionShell
        id="early-starts"
        title="Early starts"
        subtitle={`CCR started before ${data.cutoff} · Traffic authorizes the $${amount}`}
        badges={
          <>
            {pending > 0 && <span className="chip-warning rounded-full px-2 py-0.5 text-2xs font-semibold">{pending} awaiting</span>}
            {authorized > 0 && <span className="chip-success rounded-full px-2 py-0.5 text-2xs font-semibold">{authorized} authorized</span>}
          </>
        }
        count={`${items.length} visit${items.length === 1 ? '' : 's'}`}
        collapsed={collapsed}
        onToggle={toggle}
      >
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
      </BacklogSectionShell>
      {rows.declining && (
        <EarlyStartDeclineDialog item={rows.declining} amount={amount} onConfirm={rows.confirmDecline} onCancel={rows.cancelDecline} />
      )}
    </>
  );
}
