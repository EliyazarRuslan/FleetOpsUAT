'use client';

import type { ComponentProps } from 'react';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import Spinner from '@/components/ui/spinner';
import ExportButton from '@/components/ui/ExportButton';
import GlobalSearchResults from './GlobalSearchResults';

/** Board query status — drives the spinner, thin loading bar and retry alert. */
interface BoardLoadState {
  isLoading: boolean;
  isError: boolean;
  isFetching: boolean;
  /** The board has data (first fetch landed) — hides the thin loading bar. */
  hasDetail: boolean;
  refetch: () => void;
}

interface SearchToolbarProps {
  search: string;
  onSearchChange: (value: string) => void;
  load: BoardLoadState;
  canExport: boolean;
  searchActive: boolean;
  date: string;
  /** A cross-day hit was picked — jump the board there. */
  onGlobalHit: ComponentProps<typeof GlobalSearchResults>['onGo'];
}

/** Search bar + export + inline load status, with the cross-day hits band. */
export default function SearchToolbar({
  search,
  onSearchChange,
  load,
  canExport,
  searchActive,
  date,
  onGlobalHit,
}: SearchToolbarProps) {
  const { isLoading, isError, isFetching, hasDetail, refetch } = load;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <input
            type="text"
            aria-label="Search jobs by vehicle, company, scope, driver, or detail ID"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search vehicle, company, scope, driver, detail ID..."
            className="h-9 w-full rounded-lg border border-neutral-200 bg-white px-3 pr-9 text-sm focus:border-charcoal focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal"
          />
          {isLoading && (
            <span className="absolute inset-y-0 right-2 flex items-center">
              <Spinner size="sm" />
            </span>
          )}
        </div>

        <ExportButton
          items={[{ type: 'command-center', label: 'Command Center jobs' }]}
          disabled={!canExport}
          title={canExport ? undefined : 'Not permitted for your role'}
        />

        {isError && (
          <ErrorInlineAlert
            tone="danger"
            message="Couldn’t load detailing data."
            action={
              <button
                type="button"
                onClick={() => refetch()}
                disabled={isFetching}
                className="font-semibold underline underline-offset-2 hover:opacity-80 disabled:opacity-60"
              >
                {isFetching ? 'Retrying…' : 'Retry'}
              </button>
            }
          />
        )}
      </div>

      {isLoading && !hasDetail && (
        <output
          aria-label="Loading detailing data"
          className="block h-0.5 w-full overflow-hidden rounded-full bg-neutral-100"
        >
          <div className="h-full w-1/3 animate-pulse rounded-full bg-charcoal/60" />
        </output>
      )}

      {/* Cross-day hits — the planner GET is date-scoped; this band finds
          the vehicle on ANY date and jumps the board there. */}
      {searchActive && (
        <GlobalSearchResults query={search} currentDate={date} onGo={onGlobalHit} />
      )}
    </div>
  );
}
