'use client';

import { Fragment, useEffect, useState } from 'react';
import SettingsSection from '@/components/settings/SettingsSection';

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
  });
}

function statusStyle(status: string | null): string {
  switch (status) {
    case 'OK':
      return 'bg-emerald-100 text-emerald-700';
    case 'SKIPPED':
      return 'bg-neutral-100 text-neutral-600';
    case 'ERROR':
      return 'bg-red-100 text-red-700';
    default:
      return 'bg-neutral-100 text-neutral-500';
  }
}

export default function SyncStatusSection() {
  const [rows, setRows] = useState<SyncRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);

  async function load(): Promise<void> {
    try {
      setLoading(true);
      setLoadError(null);
      const res = await fetch('/api/imports/sync-state', { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error ?? 'Failed to load sync state');
      }
      setRows(json.data ?? []);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Failed to load sync state');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot bootstrap + 30s polling; the cleanup tears the interval down
    load();
    const id = setInterval(load, 30_000);
    return () => clearInterval(id);
  }, []);

  return (
    <SettingsSection
      eyebrow="Integrations"
      title="Sync Status"
      description="Per-source health of automated imports. Refreshes every 30 seconds."
    >
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-neutral-500">
          {rows.length === 0 && !loading && !loadError
            ? 'No syncs have run yet.'
            : `${rows.length} source${rows.length === 1 ? '' : 's'} tracked.`}
        </p>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="h-8 rounded-lg border border-neutral-200 px-3 text-xs font-medium text-charcoal hover:bg-neutral-50 disabled:opacity-50"
        >
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      {loadError && (
        <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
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
                return (
                  <Fragment key={r.source}>
                    <tr
                      className="border-t border-neutral-100 hover:bg-neutral-50/60"
                    >
                      <td className="px-3 py-2">
                        <p className="font-semibold text-charcoal">{label}</p>
                        <p className="text-[11px] text-neutral-400 font-mono">{r.source}</p>
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={`inline-flex items-center rounded-full px-2 py-0.5 font-semibold ${statusStyle(r.lastStatus)}`}
                        >
                          {r.lastStatus ?? '—'}
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        <p className="text-charcoal">{formatRelative(r.lastSyncedAt)}</p>
                        <p className="text-[11px] text-neutral-400">{formatAbsolute(r.lastSyncedAt)}</p>
                      </td>
                      <td className="px-3 py-2 text-right font-mono">
                        {r.lastCount ?? '—'}
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-neutral-500">
                        {r.lastMarker ?? '—'}
                      </td>
                      <td className="px-3 py-2">
                        <button
                          type="button"
                          onClick={() => setExpanded(isOpen ? null : r.source)}
                          className={`text-xs font-medium ${isError ? 'text-red-700' : 'text-charcoal'} hover:underline`}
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
                              <p className="text-[11px] uppercase tracking-section text-red-700 font-semibold">
                                Error
                              </p>
                              <pre className="whitespace-pre-wrap font-mono text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg p-3">
                                {r.lastMessage ?? '(no message recorded)'}
                              </pre>
                              <p className="text-[11px] text-neutral-500">
                                Common causes: Fabric SQL token expired (next pool refresh recovers
                                automatically); column missing from Fabric mirror; transient network
                                ECONNRESET. Hit <span className="font-semibold">Run Import</span> on
                                the matching source to retry now.
                              </p>
                            </div>
                          ) : (
                            <pre className="whitespace-pre-wrap font-mono text-xs text-neutral-700 bg-white border border-neutral-200 rounded-lg p-3">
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
