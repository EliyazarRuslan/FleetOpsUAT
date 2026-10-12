"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import Button from "@/components/ui/Button";
import EmptyState from "@/components/ui/EmptyState";
import Pagination from "@/components/ui/Pagination";
import QueryState from "@/components/ui/QueryState";
import SearchNoMatches from "@/components/ui/SearchNoMatches";
import { pageCountFor } from "@/components/ui/pageWindow";
import { usePageParam, useUrlState } from "@/hooks/useUrlState";
import { useSearchQuery } from "@/hooks/useSearchQuery";
import type { MaintenanceList as MaintenanceListResult } from "@/lib/maintenance/types";
import { getMaintenanceList } from "./api";
import MaintenanceFilters from "./MaintenanceFilters";
import MaintenanceTable from "./MaintenanceTable";
import { filterByMileage, needsMileageUpdate } from "./listHelpers";

function MileageBanner({
  stale,
  shown,
  mileageOnly,
  onToggle,
}: {
  stale: number;
  shown: number;
  mileageOnly: boolean;
  onToggle: () => void;
}) {
  if (stale === 0) return null;
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warm-border bg-[var(--status-warning-bg)] px-4 py-2.5 text-sm text-[var(--status-warning-fg)]"
    >
      <p>
        <span className="font-semibold tabular-nums">{stale}</span> of{" "}
        <span className="tabular-nums">{shown}</span> vehicles on this page
        need a mileage update (no dated reading in the last 30 days).
      </p>
      <Button variant="command" size="sm" onClick={onToggle}>
        {mileageOnly ? "Show all vehicles" : "Show only these"}
      </Button>
    </div>
  );
}

function NoResults({ query, onClearSearch, onClearFilters }: { query: string; onClearSearch: () => void; onClearFilters: () => void }) {
  if (query) return <SearchNoMatches noun="vehicles" query={query} onClear={onClearSearch} />;
  return (
    <EmptyState
      bare
      compact
      title="No vehicles match these filters"
      description="The selected item, due status or mileage filter leaves nothing to show."
      action={
        <Button variant="command" size="sm" onClick={onClearFilters}>
          Clear filters
        </Button>
      }
    />
  );
}

function ResultsCard({
  results,
  mileageOnly,
  query,
  page,
  onPage,
  onManage,
  onClearSearch,
  onClearFilters,
}: {
  results: MaintenanceListResult;
  mileageOnly: boolean;
  query: string;
  page: number;
  onPage: (page: number) => void;
  onManage: (id: string) => void;
  onClearSearch: () => void;
  onClearFilters: () => void;
}) {
  const rows = filterByMileage(results.data, mileageOnly);
  const { total, pageSize } = results.meta;
  return (
    <section className="card overflow-hidden" aria-label="Vehicles">
      {rows.length === 0 ? (
        <NoResults query={query} onClearSearch={onClearSearch} onClearFilters={onClearFilters} />
      ) : (
        <MaintenanceTable vehicles={rows} onManage={onManage} />
      )}
      <Pagination
        page={page}
        pageCount={pageCountFor(total, pageSize)}
        onPage={onPage}
        total={total}
        pageSize={pageSize}
        noun="vehicle"
      />
    </section>
  );
}

/** Search, filters and page from the query string (?q=&category=&status=&mileage=stale&page=). */
function useMaintenanceListState() {
  const { params, setParams } = useUrlState();
  const [page, setPage] = usePageParam();
  const search = useSearchQuery({
    initial: params.get("q") ?? "",
    onCommit: (q) => setParams({ q, page: null }),
  });
  const category = params.get("category") ?? "";
  // Due status only applies within one maintenance item.
  const status = category ? params.get("status") ?? "" : "";
  const mileageOnly = params.get("mileage") === "stale";
  // Any filter change returns to page 1.
  const setFilter = (key: string, value: string | null) => setParams({ [key]: value, page: null });
  // Clearing the item also clears the status that depended on it.
  const setCategory = (value: string) =>
    setParams({ category: value || null, ...(value ? {} : { status: null }), page: null });
  const clearFilters = () => setParams({ category: null, status: null, mileage: null, page: null });
  return { search, category, status, mileageOnly, page, setPage, setFilter, setCategory, clearFilters };
}

export default function MaintenanceList({
  active,
  onManage,
}: {
  active: boolean;
  onManage: (id: string) => void;
}) {
  const state = useMaintenanceListState();
  const { search, category, status, mileageOnly, page } = state;
  const filters = { q: search.query, category, status, page };
  const query = useQuery({
    queryKey: ["maintenance", "list", filters],
    queryFn: ({ signal }) => getMaintenanceList(filters, signal),
    enabled: active,
    placeholderData: keepPreviousData,
  });
  const results = query.data;
  const stale = results ? results.data.filter(needsMileageUpdate).length : 0;
  return (
    <>
      <MaintenanceFilters
        values={{ search: search.input, category, status, mileageOnly }}
        onSearch={search.onChange}
        onClearSearch={search.clear}
        onCategory={state.setCategory}
        onStatus={(value) => state.setFilter("status", value)}
        onMileageOnly={(value) => state.setFilter("mileage", value ? "stale" : null)}
      />
      {results && (
        <MileageBanner
          stale={stale}
          shown={results.data.length}
          mileageOnly={mileageOnly}
          onToggle={() => state.setFilter("mileage", mileageOnly ? null : "stale")}
        />
      )}
      <QueryState query={query} what="vehicles">
        {results && (
          <ResultsCard
            results={results}
            mileageOnly={mileageOnly}
            query={search.query}
            page={page}
            onPage={state.setPage}
            onManage={onManage}
            onClearSearch={search.clear}
            onClearFilters={state.clearFilters}
          />
        )}
      </QueryState>
      <p className="text-xs text-neutral-500">
        Plans start unconfigured unless an existing servicing baseline is
        available. Confirm intervals against GBCR policy before enabling a plan.
      </p>
    </>
  );
}
