'use client';

import { Fragment, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import SettingsSection from '@/components/settings/SettingsSection';
import StatusBadge from '@/components/ui/StatusBadge';
import { SYNC_SOURCE_JOB, syncFreshness } from '../_lib/syncFreshness';
import SyncJobLink from './SyncJobLink';

interface SyncRow {
  source: string;
  lastCount: number | null;
  lastMarker: string | null;
  lastSyncedAt: string | null;
  lastStatus: 'OK' | 'SKIPPED' | 'ERROR' | string | null;
  lastMessage: string | null;
  updatedAt: string | null;
}

/** Friendly label for an internal source key. Extend as more importers land. */
const SOURCE_LABELS: Record<string, string> = {
  'fleet-listing-maximo': 'Fleet Listing — Maximo',
};

function formatRelative(iso: string | null): string {
  if (!iso) return '—';
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return '—';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86_400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86_400)}d ago`;
}

function formatAbsolute(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-SG', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'Asia/Singapore',
  });
}

interface CronJobState {
  key: string;
  label: string;
  enabled: boolean;
}

/** Scheduled-job states (shares the Scheduled Jobs section's cache). */
function useCronJobs(): Map<string, CronJobState> {
  const { data } = useQuery<{ success: boolean; data?: { jobs: CronJobState[] } }>({
    queryKey: ['settings', 'cron'],
    queryFn: async () => {
      const res = await fetch('/api/settings/cron');
      if (!res.ok) throw new Error('Failed to load cron settings');
      return res.json();
    },
    staleTime: 30 * 1000,
  });
  return new Map((data?.data?.jobs ?? []).map((j) => [j.key, j]));
}

export default function SyncStatusSection() {
  const [expanded, setExpanded] = useState<string | null>(null);

  // Per-source sync health, polled every 30s. On a failed refetch react-query
  // keeps the last good `data` while surfacing `error`, mirroring the previous
  // load() which only replaced rows on success.
  const cronJobs = useCronJobs();
  const { data: rows = [], error, isFetching, refetch, dataUpdatedAt } = useQuery<SyncRow[]>({
    queryKey: ['imports', 'sync-state'],
    queryFn: async () => {
      const res = await fetch('/api/imports/sync-state', { cache: 'no-store' });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error ?? 'Failed to load sync state');
      }
      const json = await res.json();
      if (!json.success) {
        throw new Error(json.error ?? 'Failed to load sync state');
      }
      return (json.data ?? []) as SyncRow[];
    },
    refetchInterval: 30_000,
  });

  const loading = isFetching;
  const loadError = error ? (error instanceof Error ? error.message : 'Failed to load sync state') : null;

  return (
    <SettingsSection
      eyebrow="Integrations"
      title="Sync Status"
      description="Per-source health of automated imports. A source turns amber when its last sync is 24 hours old or its scheduled job is disabled. Refreshes every 30 seconds."
    >
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-neutral-500">
          {rows.length === 0 && !loading && !loadError
            ? 'No syncs have run yet.'
            : `${rows.length} source${rows.length === 1 ? '' : 's'} tracked.`}
        </p>
        <button
          type="button"
          onClick={() => refetch()}
          disabled={loading}
          className="h-8 rounded-md border border-neutral-200 px-3 text-xs font-medium text-ink hover:bg-neutral-50 disabled:opacity-50"
        >
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      {loadError && (
        <p className="text-xs text-[var(--status-danger-fg)] bg-[var(--status-danger-bg)] border border-[var(--status-danger-border)] rounded-md px-3 py-2">
          {loadError}
        </p>
      )}

      {rows.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-neutral-200">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-neutral-50 text-left text-neutral-500 uppercase tracking-section">
                <th className="px-3 py-2">Source</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Last Sync</th>
                <th className="px-3 py-2 text-right">Rows</th>
                <th className="px-3 py-2">Marker</th>
                <th className="px-3 py-2">Detail</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const isOpen = expanded === r.source;
                const label = SOURCE_LABELS[r.source] ?? r.source;
                const isError = r.lastStatus === 'ERROR';
                const job = cronJobs.get(SYNC_SOURCE_JOB[r.source] ?? '');
                const fresh = syncFreshness({
                  lastStatus: r.lastStatus,
                  lastSyncedAt: r.lastSyncedAt,
                  jobEnabled: job?.enabled,
                  now: dataUpdatedAt,
                });
                return (
                  <Fragment key={r.source}>
                    <tr
                      className="border-t border-neutral-100 hover:bg-neutral-50/60"
                    >
                      <td className="px-3 py-2">
                        <p className="font-semibold text-ink">{label}</p>
                        <p className="text-2xs text-neutral-400 font-mono">{r.source}</p>
                        {job && <SyncJobLink label={job.label} enabled={job.enabled} />}
                      </td>
                      <td className="px-3 py-2">
                        <StatusBadge tone={fresh.tone} size="sm">
                          {fresh.label}
                        </StatusBadge>
                        {fresh.reason && <p className="mt-1 max-w-56 text-xs text-neutral-500">{fresh.reason}</p>}
                      </td>
                      <td className="px-3 py-2">
                        <p className="text-ink">{formatRelative(r.lastSyncedAt)}</p>
                        <p className="text-2xs text-neutral-400">{formatAbsolute(r.lastSyncedAt)}</p>
                      </td>
                      <td className="px-3 py-2 text-right font-mono">
                        {r.lastCount ?? '—'}
                      </td>
                      <td className="px-3 py-2 font-mono text-2xs text-neutral-500">
                        {r.lastMarker ?? '—'}
                      </td>
                      <td className="px-3 py-2">
                        <button
                          type="button"
                          onClick={() => setExpanded(isOpen ? null : r.source)}
                          className={`text-xs font-medium ${isError ? 'text-[var(--status-danger-fg)]' : 'text-ink'} hover:underline`}
                        >
                          {isOpen ? 'Hide' : isError ? 'View error' : 'View'}
                        </button>
                      </td>
                    </tr>
                    {isOpen && (
                      <tr className="bg-neutral-50/60 border-t border-neutral-100">

                        <td colSpan={6} className="px-3 py-3">
                          {isError ? (
                            <div className="space-y-1">
                              <p className="text-2xs uppercase tracking-section text-[var(--status-danger-fg)] font-semibold">
                                Error
                              </p>
                              <pre className="whitespace-pre-wrap font-mono text-xs text-[var(--status-danger-fg)] bg-[var(--status-danger-bg)] border border-[var(--status-danger-border)] rounded-lg p-3">
                                {r.lastMessage ?? '(no message recorded)'}
                              </pre>
                              <p className="text-2xs text-neutral-500">
                                Common causes: Fabric SQL token expired (next pool refresh recovers
                                automatically); column missing from Fabric mirror; transient network
                                ECONNRESET. Hit <span className="font-semibold">Run Import</span> on
                                the matching source to retry now.
                              </p>
                            </div>
                          ) : (
                            <pre className="whitespace-pre-wrap font-mono text-xs text-neutral-700 bg-surface-raised border border-neutral-200 rounded-lg p-3">
                              {r.lastMessage ?? '(no message recorded)'}
                            </pre>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </SettingsSection>
  );
}
