'use client';

import SettingsSection from '@/components/settings/SettingsSection';
import Button from '@/components/ui/Button';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import StatusBadge from '@/components/ui/StatusBadge';
import type { MaximoSyncSummary } from '@/server/maximo/summary';
import { formatRelative, isOlderThan } from '../../_lib/formatRelative';
import { TableRowSkeleton } from '../skeletons';
import { COUNT_ORDER, STATE_LABEL, STATE_TONE } from './labels';
import ProblemTable from './ProblemTable';
import RecentActivity from './RecentActivity';
import { useMaximoSync } from './useMaximoSync';

const STALE_AFTER_MS = 2 * 3_600_000;
const MOCK_NOTICE = 'Mock mode — nothing is sent to Maximo. Work-order numbers starting MOCK- are not real.';

/** Settings → Maximo Sync (spec 2026-11-20): is the work-order sync healthy, and retry what is stuck. */
export default function MaximoSyncSection() {
  const { query, retry, retryingJobId } = useMaximoSync();
  const result = query.data;
  return (
    <SettingsSection
      eyebrow="Maximo"
      title="Maximo work-order sync"
      description="Whether workshop jobs and their Maximo work orders are in step, and what needs a person."
    >
      {query.isError && (
        <ErrorInlineAlert
          message={query.error instanceof Error ? query.error.message : 'Maximo sync status is unavailable.'}
          action={<Button type="button" size="compact" variant="command" onClick={() => void query.refetch()}>Try again</Button>}
        />
      )}
      {query.isLoading && (
        <div className="card" role="status" aria-busy="true">
          <span className="sr-only">Loading Maximo sync status</span>
          {Array.from({ length: 4 }).map((_, i) => <TableRowSkeleton key={i} cols={4} />)}
        </div>
      )}
      {result?.kind === 'off' && <p className="card p-4 text-sm text-neutral-600">Maximo sync is switched off on this server.</p>}
      {result?.kind === 'ready' && (
        <SyncOverview summary={result.summary} retryingJobId={retryingJobId} onRetry={retry} />
      )}
    </SettingsSection>
  );
}

interface OverviewProps {
  summary: MaximoSyncSummary;
  retryingJobId: string | null | undefined;
  onRetry: (workshopJobId: string) => void;
}

function SyncOverview({ summary, retryingJobId, onRetry }: OverviewProps) {
  return (
    <div className="space-y-5">
      {summary.mode === 'mock' && <ErrorInlineAlert tone="warning" message={MOCK_NOTICE} className="w-full" />}
      <ModeLine summary={summary} />
      <div className="flex flex-wrap gap-2">
        {COUNT_ORDER.map((s) => (
          <StatusBadge key={s} tone={STATE_TONE[s]}>{`${STATE_LABEL[s]}: ${summary.counts[s]}`}</StatusBadge>
        ))}
      </div>
      <StatusRead at={summary.lastStatusRead.at} status={summary.lastStatusRead.status} />
      <section aria-labelledby="maximo-problems" className="space-y-2">
        <h3 id="maximo-problems" className="text-sm font-semibold text-ink">Needs attention</h3>
        <ProblemTable problems={summary.problems} retryingJobId={retryingJobId} onRetry={onRetry} />
      </section>
      <section aria-labelledby="maximo-recent" className="space-y-2">
        <h3 id="maximo-recent" className="text-sm font-semibold text-ink">Recent activity</h3>
        <RecentActivity recent={summary.recent} />
      </section>
    </div>
  );
}

function ModeLine({ summary }: { summary: MaximoSyncSummary }) {
  const scope = summary.pilotVendorCount > 0
    ? `Pilot: ${summary.pilotVendorCount} ${summary.pilotVendorCount === 1 ? 'workshop' : 'workshops'}`
    : 'All workshops';
  const sites = summary.siteIds.length > 0 ? `Site ${summary.siteIds.join(', ')}` : 'No site set';
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-neutral-600">
      <StatusBadge tone={summary.mode === 'live' ? 'success' : 'warning'}>{summary.mode === 'live' ? 'Live' : 'Mock'}</StatusBadge>
      <span>{summary.startAt ? `Syncing from ${summary.startAt}` : 'No start date set'}</span>
      <span>{scope}</span>
      <span>{sites}</span>
    </div>
  );
}

function StatusRead({ at, status }: { at: string | null; status: string | null }) {
  const failed = status !== null && status !== 'OK';
  const stale = failed || isOlderThan(at, STALE_AFTER_MS);
  return (
    <p
      data-stale={stale}
      className={stale ? 'text-sm font-medium text-[var(--status-warning-fg)]' : 'text-sm text-neutral-600'}
    >
      Status last read from Maximo: {at ? formatRelative(at) : 'never'}
      {failed && ' — last attempt failed'}
    </p>
  );
}
