'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import Page from '@/components/ui/Page';
import PageHeader from '@/components/ui/PageHeader';
import ExportButton from '@/components/ui/ExportButton';
import Pagination from '@/components/ui/Pagination';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import { pageCountFor } from '@/components/ui/pageWindow';
import { fmtCount } from '@/lib/format/number';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import CompletedJobDetailModal from './CompletedJobDetailModal';
import ApproveReopenDialog, { type ReopenTarget } from './ApproveReopenDialog';
import CompletedJobsTable from './CompletedJobsTable';
import JobCompletedFilters from './JobCompletedFilters';
import { COMPLETED_PAGE_SIZE, useCompletedJobs } from './useCompletedJobs';
import { useReopenJob } from './useReopenJob';

/** Detail drawer id; it closes once its row is no longer in the (settled) list. */
function useDetailDrawer(rowIds: string[] | null) {
  const [detailId, setDetailId] = useState<string | null>(null);
  if (detailId && rowIds && !rowIds.includes(detailId)) setDetailId(null);
  return [detailId, setDetailId] as const;
}

function usePermissions() {
  const detailing = useModulePermissions('detailing');
  return {
    // Reopen approval is a `detailing` action; the export belongs to this page's module.
    canApproveReopen: detailing.canDo('approve-reopen'),
    // A direct reopen is a plain status write on the job — the planner's Reopen
    // button does the same PATCH, gated on the `status` field permission.
    canReopen: detailing.canEdit('status'),
    canExport: useModulePermissions('job-completed').canDo('export'),
  };
}

export default function JobCompletedWorkspace() {
  const list = useCompletedJobs();
  const { query, page, setPage } = list;
  const rows = query.data?.rows ?? [];
  const total = query.data?.total ?? 0;
  const settledIds = query.data && !query.isPlaceholderData ? rows.map((r) => r.id) : null;
  const [detailId, setDetailId] = useDetailDrawer(settledIds);
  const [reviewTarget, setReviewTarget] = useState<ReopenTarget | null>(null);
  const queryClient = useQueryClient();
  const perms = usePermissions();
  // Reopening the last row on a page steps back a page instead of showing nothing.
  const reopen = useReopenJob(() => {
    if (rows.length === 1 && page > 1) setPage(page - 1);
  });

  return (
    <Page>
      <PageHeader
        title="Job Completed"
        description={`${query.data ? fmtCount(total, 'record') : '—'} · Detailing jobs marked completed`}
        actions={
          <ExportButton
            items={[{ type: 'job-completed', label: 'Completed jobs' }]}
            disabled={!perms.canExport}
            title={perms.canExport ? undefined : 'Not permitted for your role'}
            rowCount={query.data && !list.filtered ? total : undefined}
          />
        }
      />

      <JobCompletedFilters search={list.search} range={list.range} onRange={list.setRange}
        backToBack={list.b2b}
        onBackToBack={list.setB2b}
      />

      {query.isError && (
        <ErrorInlineAlert
          message={query.error instanceof Error ? query.error.message : 'Failed to load completed jobs'}
        />
      )}

      <CompletedJobsTable
        rows={rows}
        resetKey={JSON.stringify([page, list.search.query, list.range.from, list.range.to, list.b2b])}
        loading={query.isPending}
        filtered={list.filtered}
        onOpen={(r) => setDetailId(r.id)}
        canReopen={perms.canReopen}
        canApproveReopen={perms.canApproveReopen}
        onReopen={reopen.setTarget}
        onReviewReopen={(r) =>
          setReviewTarget({
            id: r.id,
            vehicleNumber: r.vehicleNumber,
            reopenRequestedBy: r.reopenRequestedBy ?? null,
          })
        }
      />
      <Pagination
        page={page}
        pageCount={pageCountFor(total, COMPLETED_PAGE_SIZE)}
        onPage={setPage}
        total={total}
        pageSize={COMPLETED_PAGE_SIZE}
        noun="job"
      />

      <CompletedJobDetailModal jobId={detailId} onClose={() => setDetailId(null)} />

      <ApproveReopenDialog
        target={reviewTarget}
        onClose={() => setReviewTarget(null)}
        onApproved={() => {
          setReviewTarget(null);
          void queryClient.invalidateQueries({ queryKey: ['job-completed'] });
        }}
      />

      <ConfirmDialog
        open={reopen.target !== null}
        onClose={() => reopen.setTarget(null)}
        onConfirm={reopen.confirm}
        loading={reopen.pending}
        variant="info"
        title={`Reopen ${reopen.target?.vehicleNumber || 'this job'}?`}
        description={
          reopen.target
            ? 'The job returns to Ready To Return Vehicles on the Command Center planner and leaves this list.'
            : undefined
        }
        confirmLabel="Reopen to Ready To Return"
      />
    </Page>
  );
}
