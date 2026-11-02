'use client';

import { useCallback, useMemo, useReducer, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import EmptyState from '@/components/ui/EmptyState';
import Spinner from '@/components/ui/spinner';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import { downloadHistoryWorkbook, fetchEventPage, fetchSummary } from '../_lib/api';
import { DEFAULT_RANGE, resolveRange, type RangeSelection } from '../_lib/range';
import { serializeTypes, typeFilterReducer } from '../_lib/typeFilter';
import type { VehicleEventType, VehicleHistoryPage, VehicleHistorySummary } from '../_lib/types';
import HistoryTimeline from './HistoryTimeline';
import { TYPE_LABEL } from '../_lib/eventTypes';
import RangeChips from './RangeChips';
import TypeFilterBand from './TypeFilterBand';
import VehicleHeaderCard from './VehicleHeaderCard';

const NO_EXPORT_RIGHT = 'Your role cannot export vehicle history — ask an admin for the export permission.';

function historyFailures(summary: VehicleHistorySummary | null, pages: VehicleHistoryPage[] = []) {
  return [...new Set([...(summary?.failedSources ?? []), ...pages.flatMap(page => page.failedSources ?? [])])];
}

function historyFloor(summary: VehicleHistorySummary | null) {
  return summary?.failedSources?.length ? null : summary?.firstEventAt ?? null;
}

interface VehicleHistoryViewProps {
  vehicleNumber: string;
}

/**
 * Unknown plate with nothing recorded against it — most likely a typo, so the
 * view offers the search again rather than an empty timeline scaffold.
 */
function isUnknownPlate(loaded: boolean, summary: VehicleHistorySummary | null): boolean {
  return loaded && !summary?.failedSources?.length && !summary?.vehicle && (summary?.totalEvents ?? 0) === 0;
}

/**
 * Everything downstream of a chosen plate. Mounted with the plate as its key,
 * so switching vehicles starts from a clean range and filter selection rather
 * than carrying the previous vehicle's view across.
 */
export default function VehicleHistoryView({ vehicleNumber }: VehicleHistoryViewProps) {
  const [types, dispatchTypes] = useReducer(typeFilterReducer, []);
  const [range, setRange] = useState<RangeSelection>(DEFAULT_RANGE);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const permissions = useModulePermissions('vehicle-history');
  const canExport = permissions.canDo('export');

  const summaryQuery = useQuery({
    queryKey: ['vh-summary', vehicleNumber],
    queryFn: () => fetchSummary(vehicleNumber),
    staleTime: 60_000,
  });

  const summary = summaryQuery.data ?? null;
  const firstEventAt = historyFloor(summary);

  // Anchored once so the preset windows don't shift the query key on every render.
  const now = useMemo(() => new Date(), []);
  const { since, before } = useMemo(
    () => resolveRange(range, firstEventAt, now),
    [range, firstEventAt, now],
  );

  const typesKey = serializeTypes(types);

  const eventsQuery = useInfiniteQuery({
    queryKey: ['vh-events', vehicleNumber, since, before, typesKey],
    queryFn: ({ pageParam }) => fetchEventPage({ vehicle: vehicleNumber, since, before: pageParam, types }),
    initialPageParam: before,
    getNextPageParam: (lastPage) => lastPage.nextBefore,
    staleTime: 30_000,
  });

  const events = useMemo(
    () => eventsQuery.data?.pages.flatMap((page) => page.events) ?? [],
    [eventsQuery.data],
  );
  const failedSources = historyFailures(summary, eventsQuery.data?.pages);
  const incomplete = failedSources.length > 0;

  const onToggleType = useCallback((value: VehicleEventType) => dispatchTypes({ kind: 'toggle', value }), []);
  const onClearTypes = useCallback(() => dispatchTypes({ kind: 'clear' }), []);

  const download = useCallback(async () => {
    setDownloading(true);
    setDownloadError(null);
    try {
      await downloadHistoryWorkbook(vehicleNumber, since, types, before);
    } catch (caught) {
      setDownloadError(caught instanceof Error ? caught.message : 'Download failed');
    } finally {
      setDownloading(false);
    }
  }, [vehicleNumber, since, types, before]);

  if (summaryQuery.isError) {
    return <SummaryError vehicleNumber={vehicleNumber} error={summaryQuery.error} onRetry={() => summaryQuery.refetch()} />;
  }

  if (isUnknownPlate(summaryQuery.isSuccess, summary)) {
    return <UnknownPlate vehicleNumber={vehicleNumber} />;
  }

  return (
    <div className="space-y-4">
      <VehicleHeaderCard
        vehicleNumber={vehicleNumber}
        summary={summary}
        loading={summaryQuery.isPending}
      />

      {incomplete && <div role="alert" className="card flex flex-wrap items-center justify-between gap-3 p-4 text-sm text-[var(--status-warning-fg)]"><p>Incomplete history — unavailable sources: {failedSources.map(type => TYPE_LABEL[type]).join(', ')}. Counts may be understated.</p><button type="button" onClick={() => { void summaryQuery.refetch(); void eventsQuery.refetch(); }} className="interactive min-h-11 rounded-lg px-3 font-semibold">Retry sources</button></div>}
      <div className="card flex flex-wrap items-end gap-x-6 gap-y-3 p-4">
      <TypeFilterBand
        counts={summary?.counts}
        failedSources={summary?.failedSources}
        selected={types}
        onToggle={onToggleType}
        onClear={onClearTypes}
      />

      <RangeChips value={range} onChange={setRange} />
      </div>

      {downloadError && (
        <p role="alert" className="rounded-lg border border-[var(--color-danger)] bg-surface-raised px-4 py-3 text-sm text-[var(--status-danger-fg)]">
          {downloadError}
        </p>
      )}

      <HistoryTimeline
        // Remount on a filter/range change so paging restarts at the newest
        // page instead of stranding the reader mid-way through old results.
        key={`${typesKey}|${since ?? ''}|${before ?? ''}`}
        events={events}
        loading={eventsQuery.isPending || summaryQuery.isPending}
        incomplete={incomplete}
        error={eventsQuery.isError ? toError(eventsQuery.error) : null}
        onRetry={() => eventsQuery.refetch()}
        hasMore={Boolean(eventsQuery.hasNextPage)}
        loadingMore={eventsQuery.isFetchingNextPage}
        onLoadMore={() => eventsQuery.fetchNextPage()}
        filtered={types.length > 0 || range.preset !== 'all'}
        actions={<HistoryExportButton canExport={canExport} unavailable={incomplete || eventsQuery.isPending || eventsQuery.isError || events.length === 0} downloading={downloading} onClick={download} />}
      />
    </div>
  );
}

function SummaryError({ vehicleNumber, error, onRetry }: { vehicleNumber: string; error: unknown; onRetry: () => void }) {
  return (
    <EmptyState
      tone="error"
      title={`Couldn't look up ${vehicleNumber}`}
      description={error instanceof Error ? error.message : 'The lookup did not respond.'}
      action={
        <button
          type="button"
          onClick={onRetry}
          className="interactive h-9 rounded-lg bg-[var(--color-primary)] px-4 text-sm font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-dark)]"
        >
          Try again
        </button>
      }
    />
  );
}

function UnknownPlate({ vehicleNumber }: { vehicleNumber: string }) {
  return (
    <EmptyState
      title={`Nothing on record for ${vehicleNumber}`}
      description="This number isn't in the fleet register and no activity has been logged against it. Check the plate, or try another."
    />
  );
}

/** Excel export — disabled without the export grant or while a download is in flight. */
function HistoryExportButton({ canExport, unavailable, downloading, onClick }: { canExport: boolean; unavailable: boolean; downloading: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!canExport || unavailable || downloading}
      title={!canExport ? NO_EXPORT_RIGHT : unavailable ? 'Export requires loaded records with all sources available' : 'Download this timeline as Excel'}
      className="interactive inline-flex h-9 items-center gap-2 rounded-lg bg-[var(--color-primary)] px-3 text-sm font-semibold text-[var(--color-on-primary)] hover:bg-[var(--color-primary-dark)] disabled:cursor-not-allowed disabled:opacity-50"
    >
      {downloading ? (
        <Spinner size="sm" />
      ) : (
        <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75} aria-hidden>
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3"
          />
        </svg>
      )}
      {downloading ? 'Preparing' : 'Export'}
    </button>
  );
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error('The history endpoint did not respond.');
}
