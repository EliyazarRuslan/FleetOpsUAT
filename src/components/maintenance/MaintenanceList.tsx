"use client";

import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import Button from "@/components/ui/Button";
import EmptyState from "@/components/ui/EmptyState";
import TablePager from "@/components/ui/TablePager";
import type { MaintenanceList as MaintenanceListResult } from "@/lib/maintenance/types";
import { getMaintenanceList } from "./api";
import MaintenanceFilters from "./MaintenanceFilters";
import MaintenanceTable from "./MaintenanceTable";
import { filterByMileage, needsMileageUpdate } from "./listHelpers";
import { useDebouncedSearch } from "./useDebouncedSearch";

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

function ResultsCard({
  results,
  mileageOnly,
  page,
  onPage,
  onManage,
}: {
  results: MaintenanceListResult;
  mileageOnly: boolean;
  page: number;
  onPage: (page: number) => void;
  onManage: (id: string) => void;
}) {
  const rows = filterByMileage(results.data, mileageOnly);
  const { total, pageSize } = results.meta;
  return (
    <section className="card overflow-hidden" aria-label="Vehicles">
      {rows.length === 0 ? (
        <EmptyState
          bare
          compact
          title="No vehicles match these filters"
          description="Clear a filter or try another search."
        />
      ) : (
        <MaintenanceTable vehicles={rows} onManage={onManage} />
      )}
      <TablePager
        page={page}
        pageCount={Math.max(1, Math.ceil(total / pageSize))}
        onPage={onPage}
        total={total}
        pageSize={pageSize}
        label="vehicles"
      />
    </section>
  );
}

export default function MaintenanceList({
  active,
  onManage,
}: {
  active: boolean;
  onManage: (id: string) => void;
}) {
  const search = useDebouncedSearch(300);
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("");
  const [mileageOnly, setMileageOnly] = useState(false);
  // Page resets whenever the server-side filters change (derived, no effect).
  const filterKey = `${search.value}|${category}|${status}`;
  const [paging, setPaging] = useState({ key: filterKey, page: 1 });
  const page = paging.key === filterKey ? paging.page : 1;
  const filters = { q: search.value, category, status, page };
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
        onCategory={setCategory}
        onStatus={setStatus}
        onMileageOnly={setMileageOnly}
      />
      {results && (
        <MileageBanner
          stale={stale}
          shown={results.data.length}
          mileageOnly={mileageOnly}
          onToggle={() => setMileageOnly((current) => !current)}
        />
      )}
      {query.isPending && active && (
        <p role="status" className="card p-5 text-sm text-neutral-500">
          Loading vehicles…
        </p>
      )}
      {query.error && (
        <EmptyState
          compact
          tone="error"
          title="Couldn't load vehicles"
          description={query.error.message}
          action={
            <Button variant="command" size="sm" onClick={() => void query.refetch()}>
              Retry
            </Button>
          }
        />
      )}
      {!query.error && results && (
        <ResultsCard
          results={results}
          mileageOnly={mileageOnly}
          page={page}
          onPage={(next) => setPaging({ key: filterKey, page: next })}
          onManage={onManage}
        />
      )}
      <p className="text-xs text-neutral-500">
        Plans start unconfigured unless an existing servicing baseline is
        available. Confirm intervals against GBCR policy before enabling a plan.
      </p>
    </>
  );
}
