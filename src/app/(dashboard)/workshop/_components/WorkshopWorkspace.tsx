'use client';

import { useMemo, useState } from 'react';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import { useSearchQuery } from '@/hooks/useSearchQuery';
import { usePageParam, useUrlEnum, useUrlString } from '@/hooks/useUrlState';
import Page from '@/components/ui/Page';
import PageHeader from '@/components/ui/PageHeader';
import ExportButton from '@/components/ui/ExportButton';
import Button from '@/components/ui/Button';
import Pagination from '@/components/ui/Pagination';
import Modal from '@/components/ui/modal';
import { modalTitle } from '@/components/ui/dialogClose';
import WorkshopHistoryPanel from '@/components/fleet/WorkshopHistoryPanel';
import { useWorkshopQueue, WORKSHOP_PAGE_SIZE } from './useWorkshopQueue';
import { useCheckIn } from './useCheckIn';
import { useWorkshopJobCount } from './workshopSummaryQuery';
import QuotationPanel from './QuotationPanel';
import WorkshopVendorsSection from './vendor-users/WorkshopVendorsSection';
import VendorNotSetQueue from './vendor-not-set/VendorNotSetQueue';
import { useCanManageVendorLogins } from './vendor-users/vendorLoginAccess';
import WorkshopSummary from './WorkshopSummary';
import WorkshopToolbar from './WorkshopToolbar';
import CheckInForm from './CheckInForm';
import WorkshopJobsList from './WorkshopJobsList';
import WorkshopJobDrawer from './WorkshopJobDrawer';
import JobFieldDialog from './JobFieldDialog';
import UpdateStatus from './UpdateStatus';
import CustomerUpdateDialog from './CustomerUpdateDialog';
import type { JobField, JobRowActions } from './jobRowActions';
import { buildWorkshopView } from './workshopList';
import { errorMessage, notPermitted, workshopDescription, workshopListPhase, type GroupBy, type WorkshopJob } from './workshopJobs';

const GROUPS: readonly GroupBy[] = ['', 'workshop', 'cce'];

/** Dialogs opened from a row or the drawer. */
function useRowDialogs() {
  const [openJobId, setOpenJobId] = useState<string | null>(null);
  const [quoteJob, setQuoteJob] = useState<WorkshopJob | null>(null);
  const [historyVehicle, setHistoryVehicle] = useState<string | null>(null);
  const [customerUpdateJob, setCustomerUpdateJob] = useState<WorkshopJob | null>(null);
  const [fieldEdit, setFieldEdit] = useState<{ job: WorkshopJob; field: JobField } | null>(null);
  return { openJobId, setOpenJobId, quoteJob, setQuoteJob, historyVehicle, setHistoryVehicle, customerUpdateJob, setCustomerUpdateJob, fieldEdit, setFieldEdit };
}

/** URL-backed list state: ?q, ?status, ?group, ?page. */
function useListState() {
  const [urlQuery, setUrlQuery] = useUrlString('q', { resetPage: true });
  const search = useSearchQuery({ initial: urlQuery, onCommit: (q) => setUrlQuery(q || null) });
  const [status, setStatus] = useUrlString('status', { resetPage: true });
  const [groupBy, setGroupBy] = useUrlEnum<GroupBy>('group', GROUPS, '', { resetPage: true });
  const [page, setPage] = usePageParam();
  return { search, status, setStatus, groupBy, setGroupBy, page, setPage };
}

// react-doctor-disable-next-line react-doctor/no-giant-component -- workshop hub: wires list state, the check-in modal and five row dialogs; each piece is its own component
export default function WorkshopWorkspace() {
  const { canDo } = useModulePermissions('workshop');
  const list = useListState();
  const dialogs = useRowDialogs();
  const { query, update } = useWorkshopQueue(list.search.query);
  const { data, isLoading, isError, error, refetch } = query;
  const checkIn = useCheckIn(() => list.setPage(1));
  const exportCount = useWorkshopJobCount();
  const canManageVendorLogins = useCanManageVendorLogins();

  const jobs = useMemo(() => data?.jobs ?? [], [data]);
  const view = useMemo(
    () => buildWorkshopView(jobs, { status: list.status, groupBy: list.groupBy, page: list.page, pageSize: WORKSHOP_PAGE_SIZE }),
    [jobs, list.status, list.groupBy, list.page],
  );
  const openJob = jobs.find((j) => j.id === dialogs.openJobId) ?? null;

  const isFiltering = Boolean(list.search.query || list.status);
  const canCheckIn = canDo('check-in');
  const clearFilters = () => { list.search.clear(); list.setStatus(null); };

  const actions: JobRowActions = {
    onOpen: (job) => dialogs.setOpenJobId(job.id),
    onSearchVehicle: (plate) => { dialogs.setOpenJobId(null); list.search.onChange(plate); },
    onUpdate: (id, payload) => update.mutate({ id, payload }),
    onQuote: dialogs.setQuoteJob,
    onHistory: dialogs.setHistoryVehicle,
    onEditField: (job, field) => dialogs.setFieldEdit({ job, field }),
    onCustomerUpdate: dialogs.setCustomerUpdateJob,
  };

  return (
    <Page>
      <PageHeader
        title="Workshop"
        description={workshopDescription({ isError, isLoading, hasData: Boolean(data), isFiltering, count: view.filteredCount })}
        actions={
          <>
            <ExportButton
              loadedCount={jobs.length}
              totalCount={data?.total}
              items={[{ type: 'workshop', label: 'Workshop jobs' }]}
              rowCount={exportCount}
              disabled={!canDo('export')}
              title={notPermitted(canDo('export'))}
            />
            <Button onClick={checkIn.show} disabled={!canCheckIn} title={notPermitted(canCheckIn)}>
              + Check in vehicle
            </Button>
          </>
        }
      />

      <details className="card p-4">
        <summary className="interactive cursor-pointer rounded-md text-sm font-semibold">Workshop overview <span className="font-normal text-neutral-500">· All workshops, not affected by list filters</span></summary>
        <div className="mt-4"><WorkshopSummary /></div>
      </details>

      {canManageVendorLogins && <WorkshopVendorsSection />}

      <WorkshopToolbar
        search={list.search.input}
        statusFilter={list.status}
        statusOptions={view.statusOptions}
        groupBy={list.groupBy}
        onSearchChange={list.search.onChange}
        onSearchClear={list.search.clear}
        onStatusChange={(v) => list.setStatus(v || null)}
        onGroupByChange={list.setGroupBy}
        onClear={clearFilters}
      />

      <VendorNotSetQueue canAssign={canDo('status-change')} />

      {data?.truncated && (
        <p role="status" className="text-xs text-[var(--status-warning-fg)]">
          Showing the first {jobs.length} of {data.total} matches — narrow the search to see the rest.
        </p>
      )}

      {checkIn.open && (
        <CheckInForm
          draft={checkIn.draft}
          onPatch={checkIn.patch}
          onSubmit={checkIn.submit}
          onCancel={checkIn.hide}
          isPending={checkIn.isPending}
          error={checkIn.error}
          canCheckIn={canCheckIn}
        />
      )}

      <UpdateStatus
        isPending={update.isPending}
        isSuccess={update.isSuccess}
        isError={update.isError}
        error={update.error}
        onRetry={() => { if (update.variables) update.mutate(update.variables); }}
        onDiscard={() => update.reset()}
      />
      <fieldset disabled={update.isPending || update.isError} className="min-w-0">
        <legend className="sr-only">Workshop jobs</legend>
        <WorkshopJobsList
          phase={workshopListPhase({ isError, isLoading, hasData: Boolean(data), count: view.filteredCount })}
          errorMessage={errorMessage(error, 'Something went wrong while loading workshop jobs.')}
          isFiltering={isFiltering}
          canCheckIn={canCheckIn}
          groups={view.groups}
          actions={actions}
          onRetry={() => refetch()}
          onClearFilters={clearFilters}
          onCheckIn={checkIn.show}
        />
      </fieldset>
      {!isLoading && !isError && (
        <Pagination page={view.page} pageCount={view.pageCount} onPage={list.setPage} total={view.filteredCount} pageSize={WORKSHOP_PAGE_SIZE} noun="job" />
      )}

      <WorkshopJobDrawer
        job={openJob}
        onClose={() => dialogs.setOpenJobId(null)}
        onSave={(id, payload) => update.mutateAsync({ id, payload })}
        actions={actions}
        canEdit={canDo('status-change')}
      />

      {dialogs.historyVehicle && (
        <Modal open onClose={() => dialogs.setHistoryVehicle(null)} size="lg" title={modalTitle('Workshop history', dialogs.historyVehicle)}>
          <WorkshopHistoryPanel vehicleNumber={dialogs.historyVehicle} />
        </Modal>
      )}

      {dialogs.customerUpdateJob && (
        <CustomerUpdateDialog key={dialogs.customerUpdateJob.id} job={dialogs.customerUpdateJob} onClose={() => dialogs.setCustomerUpdateJob(null)} />
      )}

      {dialogs.fieldEdit && (
        <JobFieldDialog
          key={`${dialogs.fieldEdit.job.id}-${dialogs.fieldEdit.field}`}
          job={dialogs.fieldEdit.job}
          field={dialogs.fieldEdit.field}
          onSave={(id, payload) => update.mutate({ id, payload })}
          onClose={() => dialogs.setFieldEdit(null)}
        />
      )}

      {dialogs.quoteJob && (
        <QuotationPanel
          key={dialogs.quoteJob.id}
          jobId={dialogs.quoteJob.id}
          vehicleNumber={dialogs.quoteJob.vehicle.vehicleNumber}
          onClose={() => dialogs.setQuoteJob(null)}
        />
      )}
    </Page>
  );
}
