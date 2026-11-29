'use client';

import Button from '@/components/ui/Button';
import BacklogSectionShell from '@/components/command-center/backlog/BacklogSectionShell';
import { useCollapsible } from '@/components/command-center/backlog/useCollapsible';
import { EARLY_JOB_AMOUNT, EARLY_JOB_CUTOFF, EARLY_JOB_TAG_LIMIT } from '@/lib/claims/earlyStart';
import { stateCounts, useEarlyJobs, type EarlyJobItem } from '../../_lib/earlyJobs';
import { earlyEarnedSummary, fmtSgd } from '../../_lib/plannerDisplay';
import EarlyJobsTable from './EarlyJobsTable';
import EarlyJobReasonDialog from './EarlyJobReasonDialog';
import { useEarlyJobRows } from './useEarlyJobRows';

interface EarlyJobsSectionProps {
  /** Board date — that day's Early Jobs. */
  date: string;
  /** Holds detailing::authorize-early-start (Traffic only). The section is theirs. */
  canDecide: boolean;
}

function HeaderBadges({ late, closed, failed }: { late: number; closed: number; failed: boolean }) {
  return (
    <>
      {failed && <span className="cc-pill" data-tone="danger">Couldn&apos;t load</span>}
      {late > 0 && <span className="cc-pill" data-tone="warning">{late} late</span>}
      {closed > 0 && <span className="cc-pill" data-tone="danger">{closed} closed — Traffic decides</span>}
    </>
  );
}

function countLabel(loading: boolean, failed: boolean, tagged: number): string {
  if (loading) return 'Loading…';
  if (failed) return '—';
  if (tagged === 0) return 'None today';
  return `${tagged} job${tagged === 1 ? '' : 's'}`;
}

/** Right-aligned header total: the job count, then what the paid states earn. */
function HeaderTotal({ label, items, amount }: { label: string; items: EarlyJobItem[]; amount: number }) {
  if (items.length === 0) return <span>{label}</span>;
  return (
    <>
      <span>{label}</span>
      <span> · {earlyEarnedSummary(items.map((i) => i.state), amount)}</span>
    </>
  );
}

function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm text-[var(--status-danger-fg)]">
      <span>Early jobs could not be loaded — {message}</span>
      <Button size="sm" variant="command" onClick={onRetry}>Retry</Button>
    </div>
  );
}

/**
 * Early jobs — the board day's jobs tagged Early Job (Job Time up to 09:15),
 * from the moment they are tagged. Traffic restores a late one or untags /
 * re-tags. Always present for Traffic (a collapsed "None today" line on quiet
 * days) and opens by itself while any job is LATE. Hidden for everyone else.
 */
export default function EarlyJobsSection({ date, canDecide }: EarlyJobsSectionProps) {
  const query = useEarlyJobs({ date }, canDecide);
  const items = query.data?.items ?? [];
  const { late, closed, tagged } = stateCounts(items);
  // Opens by itself while anything needs Traffic: a LATE row or a closed job still holding its $25.
  const needsTraffic = late + closed;
  const { collapsed, toggle } = useCollapsible(needsTraffic === 0, needsTraffic);
  const rows = useEarlyJobRows();
  if (!canDecide) return null;
  const amount = query.data?.amount ?? EARLY_JOB_AMOUNT;
  const tagLimit = query.data?.tagLimit ?? EARLY_JOB_TAG_LIMIT;
  const failed = query.isError;
  const quiet = !query.isLoading && !failed && items.length === 0;
  return (
    <>
      <BacklogSectionShell
        id="early-jobs"
        title="Early jobs"
        titleClassName="cc-section-title"
        subtitle={`Job time up to ${tagLimit} · ${fmtSgd(amount)} when the CCR departs before ${query.data?.cutoff ?? EARLY_JOB_CUTOFF}`}
        badges={<HeaderBadges late={late} closed={closed} failed={failed} />}
        count={<HeaderTotal label={countLabel(query.isLoading, failed, tagged)} items={tagged > 0 && !failed ? items : []} amount={amount} />}
        collapsed={collapsed}
        onToggle={toggle}
        empty={quiet ? `No early jobs today — jobs with Job Time up to ${tagLimit} are tagged automatically.` : null}
      >
        {failed
          ? <LoadError message={query.error instanceof Error ? query.error.message : 'try again'} onRetry={() => void query.refetch()} />
          : <EarlyJobsTable items={items} amount={amount} rows={rows} />}
      </BacklogSectionShell>
      {rows.pending && (
        <EarlyJobReasonDialog pending={rows.pending} amount={amount} onConfirm={rows.confirm} onCancel={rows.cancel} />
      )}
    </>
  );
}
