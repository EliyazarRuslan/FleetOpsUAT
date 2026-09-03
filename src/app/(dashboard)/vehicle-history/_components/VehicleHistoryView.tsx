'use client';

import { useCallback, useMemo, useReducer, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import EmptyState from '@/components/ui/EmptyState';
import Spinner from '@/components/ui/spinner';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import { downloadHistoryWorkbook, fetchEventPage, fetchSummary } from '../_lib/api';
import { DEFAULT_RANGE, resolveRange, type RangeSelection } from '../_lib/range';
import { serializeTypes, typeFilterReducer } from '../_lib/typeFilter';
import type { VehicleEventType, VehicleHistorySummary } from '../_lib/types';
import HistoryTimeline from './HistoryTimeline';
import PlateSearchInput from './PlateSearchInput';
import RangeChips from './RangeChips';
import TypeFilterBand from './TypeFilterBand';
import VehicleHeaderCard from './VehicleHeaderCard';

const NO_EXPORT_RIGHT = 'Your role cannot export vehicle history — ask an admin for the export permission.';

interface VehicleHistoryViewProps {
  vehicleNumber: string;
  onSelectVehicle: (vehicleNumber: string) => void;
}

/**
 * Unknown plate with nothing recorded against it — most likely a typo, so the
 * view offers the search again rather than an empty timeline scaffold.
 */
function isUnknownPlate(loaded: boolean, summary: VehicleHistorySummary | null): boolean {
  return loaded && !summary?.vehicle && (summary?.totalEvents ?? 0) === 0;
}

/**
 * Everything downstream of a chosen plate. Mounted with the plate as its key,
 * so switching vehicles starts from a clean range and filter selection rather
 * than carrying the previous vehicle's view across.
 */
export default function VehicleHistoryView({ vehicleNumber, onSelectVehicle }: VehicleHistoryViewProps) {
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
  const firstEventAt = summary?.firstEventAt ?? null;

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

  const onToggleType = useCallback((value: VehicleEventType) => dispatchTypes({ kind: 'toggle', value }), []);
  const onClearTypes = useCallback(() => dispatchTypes({ kind: 'clear' }), []);

  const download = useCallback(async () => {
    setDownloading(true);
    setDownloadError(null);
    try {
      await downloadHistoryWorkbook(vehicleNumber, since, types);
    } catch (caught) {
      setDownloadError(caught instanceof Error ? caught.message : 'Download failed');
    } finally {
      setDownloading(false);
    }
  }, [vehicleNumber, since, types]);

  if (summaryQuery.isError) {
    return <SummaryError vehicleNumber={vehicleNumber} error={summaryQuery.error} onRetry={() => summaryQuery.refetch()} />;
  }

  if (isUnknownPlate(summaryQuery.isSuccess, summary)) {
    return <UnknownPlate vehicleNumber={vehicleNumber} onSelectVehicle={onSelectVehicle} />;
  }

  return (
    <div className="space-y-5">
      <VehicleHeaderCard
        vehicleNumber={vehicleNumber}
        summary={summary}
        loading={summaryQuery.isPending}
        actions={<PlateSearchInput variant="compact" onSelect={onSelectVehicle} placeholder="Another vehicle…" />}
      />

      <TypeFilterBand
        counts={summary?.counts}
        selected={types}
        onToggle={onToggleType}
        onClear={onClearTypes}
      />

      <RangeChips value={range} onChange={setRange} />

      {downloadError && (
        <p role="alert" className="rounded-lg border border-[var(--color-danger)] bg-white px-4 py-3 text-sm text-[var(--color-danger)]">
          {downloadError}
        </p>
      )}

      <HistoryTimeline
        // Remount on a filter/range change so paging restarts at the newest
        // page instead of stranding the reader mid-way through old results.
        key={`${typesKey}|${since ?? ''}|${before ?? ''}`}
        events={events}
        loading={eventsQuery.isPending}
        error={eventsQuery.isError ? toError(eventsQuery.error) : null}
        onRetry={() => eventsQuery.refetch()}
        hasMore={Boolean(eventsQuery.hasNextPage)}
        loadingMore={eventsQuery.isFetchingNextPage}
        onLoadMore={() => eventsQuery.fetchNextPage()}
        filtered={types.length > 0 || range.preset !== 'all'}
        actions={<HistoryExportButton canExport={canExport} downloading={downloading} onClick={download} />}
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
          className="interactive h-9 rounded-lg bg-[var(--color-primary)] px-4 text-sm font-semibold text-charcoal hover:bg-[var(--color-primary-dark)]"
        >
          Try again
        </button>
      }
    />
  );
}

function UnknownPlate({ vehicleNumber, onSelectVehicle }: { vehicleNumber: string; onSelectVehicle: (vehicleNumber: string) => void }) {
  return (
    <EmptyState
      title={`Nothing on record for ${vehicleNumber}`}
      description="This number isn't in the fleet register and no activity has been logged against it. Check the plate, or try another."
      action={
        <div className="w-full sm:w-80">
          <PlateSearchInput variant="compact" onSelect={onSelectVehicle} placeholder="Try another vehicle number…" />
        </div>
      }
    />
  );
}

/** Excel export — disabled without the export grant or while a download is in flight. */
function HistoryExportButton({ canExport, downloading, onClick }: { canExport: boolean; downloading: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!canExport || downloading}
      title={canExport ? 'Download this timeline as Excel' : NO_EXPORT_RIGHT}
      className="interactive inline-flex h-9 items-center gap-2 rounded-lg bg-[var(--color-primary)] px-3 text-sm font-semibold text-charcoal hover:bg-[var(--color-primary-dark)] disabled:cursor-not-allowed disabled:opacity-50"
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
