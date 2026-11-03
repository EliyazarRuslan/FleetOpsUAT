'use client';

import type { ComponentProps, ReactNode } from 'react';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import Spinner from '@/components/ui/spinner';
import ExportButton from '@/components/ui/ExportButton';
import SearchInput from '@/components/ui/SearchInput';
import GlobalSearchResults from './GlobalSearchResults';
import { boardExport } from '../_lib/boardExport';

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
  filters?: ReactNode;
  search: string;
  onSearchChange: (value: string) => void;
  load: BoardLoadState;
  canExport: boolean;
  searchActive: boolean;
  date: string;
  /** Board PIC filter — the export carries it like the board does. */
  picFilter?: string;
  /** Board day total (non-cancelled jobs dated `date`); undefined while loading. */
  dayTotal?: number;
  /** A cross-day hit was picked — jump the board there. */
  onGlobalHit: ComponentProps<typeof GlobalSearchResults>['onGo'];
}

/** Search bar + export + inline load status, with the cross-day hits band. */
export default function SearchToolbar({
  search,
  filters,
  onSearchChange,
  load,
  canExport,
  searchActive,
  date,
  picFilter = '',
  dayTotal,
  onGlobalHit,
}: SearchToolbarProps) {
  const { isLoading, isError, isFetching, hasDetail, refetch } = load;
  // Export follows the board: the selected day (+ PIC / search), not every date.
  const exportScope = boardExport({ date, picFilter, search, dayTotal });
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex min-w-[200px] flex-1 items-center gap-2">
          <SearchInput
            inputSize="md"
            aria-label="Search jobs by vehicle, company, scope, driver, or detail ID"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            onClear={() => onSearchChange('')}
            placeholder="Search vehicle, company, scope, driver, detail ID..."
            className="w-full"
          />
          {isLoading && <Spinner size="sm" />}
        </div>

        {filters}
        <ExportButton
          items={[exportScope.item]}
          rowCount={exportScope.rowCount}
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
