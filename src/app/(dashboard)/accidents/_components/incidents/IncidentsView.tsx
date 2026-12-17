'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import ExportButton from '@/components/ui/ExportButton';
import Pagination from '@/components/ui/Pagination';
import QueryState from '@/components/ui/QueryState';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import { INCIDENTS_BASE, incidentKeys } from '../../_lib/incidentApi';
import { hasIncidentFilters, incidentExportParams, incidentSearchParams } from '../../_lib/incidentFilters';
import { useIncidentList } from '../../_lib/useIncidentList';
import IncidentDrawer from './drawer/IncidentDrawer';
import IncidentFilters from './IncidentFilters';
import IncidentsTable from './IncidentsTable';
import IncidentStatusStrip from './IncidentStatusStrip';
import NewIncidentModal from './NewIncidentModal';

function notSetUp(error: unknown): boolean {
  return (error as { status?: number } | null)?.status === 404;
}

/**
 * The Incidents view of /accidents (spec 2026-10-23 §5): incident cases with
 * status, severity, days down and claim state; filters, search, paging and
 * .xlsx export in the URL; a row opens the case drawer (`?case=`).
 */
export default function IncidentsView() {
  const list = useIncidentList();
  const { canDo } = useModulePermissions('accidents');
  const [creating, setCreating] = useState(false);
  const queryClient = useQueryClient();
  const onCreated = (id: string) => {
    setCreating(false);
    void queryClient.invalidateQueries({ queryKey: incidentKeys.all });
    list.setOpenCase(id);
  };
  const { query } = list;
  const data = query.data;
  const filtering = hasIncidentFilters(list.filters);

  if (query.isError && notSetUp(query.error)) {
    return <p role="status" className="card p-6 text-sm text-neutral-700">Incident tracking is not set up on this server yet.</p>;
  }

  return (
    <div className="space-y-4">
      <IncidentStatusStrip counts={data?.counts} loading={query.isPending} status={list.filters.status} onStatus={list.setters.status} />
      <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
        <IncidentFilters list={list} />
        <div className="flex shrink-0 flex-wrap gap-2">
          <ExportButton
            items={[{ type: 'accident-incidents', label: 'Accident incidents', path: `${INCIDENTS_BASE}/export`, params: incidentExportParams(list.filters) }]}
            rowCount={data?.total}
            disabled={!canDo('export')}
            title={canDo('export') ? undefined : 'Your role cannot export incidents'}
          />
          {canDo('report-create') && <Button variant="primary" onClick={() => setCreating(true)}>New incident</Button>}
        </div>
      </div>
      <QueryState
        query={query}
        what="incidents"
        isEmpty={(data?.rows.length ?? 0) === 0}
        empty={filtering
          ? { title: 'No incidents match your filters', action: <Button variant="secondary" onClick={list.clear}>Clear filters</Button> }
          : { title: 'No incidents yet', description: 'Cases reported on the phone or opened here appear in this list.' }}
      >
        <IncidentsTable
          rows={data?.rows ?? []}
          resetKey={incidentSearchParams(list.filters, list.page).toString()}
          onOpen={list.setOpenCase}
        />
      </QueryState>
      {data && (
        <Pagination page={data.page} pageCount={Math.ceil(data.total / data.pageSize)} onPage={list.setPage} total={data.total} pageSize={data.pageSize} noun="incidents" />
      )}
      <NewIncidentModal open={creating} onClose={() => setCreating(false)} onCreated={onCreated} />
      <IncidentDrawer caseId={list.openCase || null} onClose={list.closeCase} />
    </div>
  );
}
