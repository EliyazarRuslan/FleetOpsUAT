'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import Page from '@/components/ui/Page';
import PageHeader from '@/components/ui/PageHeader';
import ExportButton from '@/components/ui/ExportButton';
import Button from '@/components/ui/Button';
import TablePager from '@/components/ui/TablePager';
import { useWorkshopQueue, WORKSHOP_PAGE_SIZE } from './_components/useWorkshopQueue';
import QuotationPanel from './_components/QuotationPanel';
import WorkshopSummary from './_components/WorkshopSummary';
import WorkshopToolbar from './_components/WorkshopToolbar';
import CheckInForm from './_components/CheckInForm';
import WorkshopJobsList from './_components/WorkshopJobsList';
import JobFieldDialog from './_components/JobFieldDialog';
import UpdateStatus from './_components/UpdateStatus';
import CustomerUpdateDialog from './_components/CustomerUpdateDialog';
import type { JobField } from './_components/jobRowActions';
import Modal from '@/components/ui/modal';
import WorkshopHistoryPanel from '@/components/fleet/WorkshopHistoryPanel';
import {
  errorMessage,
  groupJobs,
  notPermitted,
  workshopDescription,
  workshopListPhase,
  type CheckInDraft,
  type GroupBy,
  type WorkshopJob,
} from './_components/workshopJobs';

// react-doctor-disable-next-line react-doctor/no-giant-component -- workshop hub with create modal + filter chips + table; sub-components inline-rendered, parent owns shared state
// react-doctor-disable-next-line react-doctor/prefer-useReducer -- mixed modal/form/filter state; each slice has independent lifecycle
// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata defined in layout
export default function WorkshopPage() {
  const { canDo } = useModulePermissions('workshop');
  // TODO: refactor to useReducer (8 useState — modal create form + list filters mixed)
  const [showCreate, setShowCreate] = useState(false);
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [workshopName, setWorkshopName] = useState('');
  const [repairType, setRepairType] = useState('SERVICING');
  const [mileageIn, setMileageIn] = useState('');
  const [wsNotes, setWsNotes] = useState('');
  const [search, setSearchValue] = useState('');
  const [page, setPage] = useState(1);
  const setSearch = (value: string) => { setSearchValue(value); setPage(1); };
  const [statusFilter, setStatusFilterValue] = useState('');
  const setStatusFilter = (value: string) => { setStatusFilterValue(value); setPage(1); };
  const [groupBy, setGroupBy] = useState<GroupBy>('');
  const [quoteJob, setQuoteJob] = useState<WorkshopJob | null>(null);
  const [historyVehicle, setHistoryVehicle] = useState<string | null>(null);
  const [customerUpdateJob, setCustomerUpdateJob] = useState<WorkshopJob | null>(null);
  const [fieldEdit, setFieldEdit] = useState<{ job: WorkshopJob; field: JobField } | null>(null);
  const queryClient = useQueryClient();

  const trimmedSearch = search.trim();
  const { query, update: updateMutation } = useWorkshopQueue(trimmedSearch, statusFilter, page);
  const { data, isLoading, isError, error, refetch } = query;
  const lastPage = Math.max(1, Math.ceil((data?.meta.total ?? 0) / WORKSHOP_PAGE_SIZE));
  useEffect(() => {
    if (!data || page <= lastPage) return;
    void queryClient.invalidateQueries({ queryKey: ['workshop'] });
    // Reconcile a server-side removal with the currently selected page.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPage(lastPage);
  }, [data, page, lastPage, queryClient]);

  const createMutation = useMutation({
    mutationFn: async (payload: Record<string, unknown>) => {
      const res = await fetch('/api/workshop', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error); }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['workshop'] });
      queryClient.invalidateQueries({ queryKey: ['fleet'] });
      queryClient.invalidateQueries({ queryKey: ['command-center'] });
      queryClient.invalidateQueries({ queryKey: ['workshop-summary'] });
      setPage(1);
      setShowCreate(false);
      setVehicleNumber(''); setWorkshopName(''); setRepairType('SERVICING'); setMileageIn(''); setWsNotes('');
    },
  });

  const jobs = useMemo(() => data?.data ?? [], [data]);
  const isFiltering = Boolean(trimmedSearch || statusFilter);
  const displayGroups = useMemo(() => groupJobs(jobs, groupBy), [jobs, groupBy]);

  const hasData = Boolean(data);
  const canCheckIn = canDo('check-in');
  const clearFilters = () => { setSearch(''); setStatusFilter(''); };

  const draft: CheckInDraft = { vehicleNumber, workshopName, repairType, mileageIn, wsNotes };
  const patchDraft = (p: Partial<CheckInDraft>) => {
    if (p.vehicleNumber !== undefined) setVehicleNumber(p.vehicleNumber);
    if (p.workshopName !== undefined) setWorkshopName(p.workshopName);
    if (p.repairType !== undefined) setRepairType(p.repairType);
    if (p.mileageIn !== undefined) setMileageIn(p.mileageIn);
    if (p.wsNotes !== undefined) setWsNotes(p.wsNotes);
  };
  const submitCheckIn = () => {
    createMutation.mutate({
      vehicleNumber,
      workshopName,
      repairType,
      mileageIn: mileageIn ? parseInt(mileageIn) : undefined,
      notes: wsNotes || undefined,
    });
  };

  return (
    <Page>
      <PageHeader
        title="Workshop"
        description={workshopDescription({ isError, isLoading, hasData, isFiltering, count: data?.meta.total ?? jobs.length })}
        actions={
          <>
            <ExportButton
              items={[{ type: 'workshop', label: 'Workshop jobs' }]}
              disabled={!canDo('export')}
              title={notPermitted(canDo('export'))}
            />
            <Button
              onClick={() => setShowCreate(true)}
              disabled={!canCheckIn}
              title={notPermitted(canCheckIn)}
            >
              + Check in vehicle
            </Button>
          </>
        }
      />

      <details className="card p-4">
        <summary className="interactive cursor-pointer rounded-lg text-sm font-semibold">Workshop overview <span className="font-normal text-neutral-500">· All workshops, not affected by list filters</span></summary>
        <div className="mt-4"><WorkshopSummary /></div>
      </details>

      {/* Search + filter toolbar */}
      <WorkshopToolbar
        search={search}
        statusFilter={statusFilter}
        groupBy={groupBy}
        onSearchChange={setSearch}
        onStatusChange={setStatusFilter}
        onGroupByChange={setGroupBy}
        onClear={clearFilters}
      />

      {showCreate && (
        <CheckInForm
          draft={draft}
          onPatch={patchDraft}
          onSubmit={submitCheckIn}
          onCancel={() => setShowCreate(false)}
          isPending={createMutation.isPending}
          error={createMutation.isError ? createMutation.error.message : null}
          canCheckIn={canCheckIn}
        />
      )}

      <UpdateStatus
        isPending={updateMutation.isPending}
        isSuccess={updateMutation.isSuccess}
        isError={updateMutation.isError}
        error={updateMutation.error}
        onRetry={() => { if (updateMutation.variables) updateMutation.mutate(updateMutation.variables); }}
        onDiscard={() => updateMutation.reset()}
      />
      <fieldset disabled={updateMutation.isPending || updateMutation.isError} className="min-w-0">
      <legend className="sr-only">Workshop jobs</legend>
      <WorkshopJobsList
        phase={workshopListPhase({ isError, isLoading, hasData, count: jobs.length })}
        errorMessage={errorMessage(error, 'Something went wrong while loading workshop jobs.')}
        isFiltering={isFiltering}
        canCheckIn={canCheckIn}
        groups={displayGroups}
        actions={{
          onSearchVehicle: setSearch,
          onUpdate: (id, payload) => updateMutation.mutate({ id, payload }),
          onQuote: setQuoteJob,
          onHistory: setHistoryVehicle,
          onEditField: (job, field) => setFieldEdit({ job, field }),
          onCustomerUpdate: setCustomerUpdateJob,
        }}
        onRetry={() => refetch()}
        onClearFilters={clearFilters}
        onCheckIn={() => setShowCreate(true)}
      />

      </fieldset>
      {!isLoading && !isError && <TablePager page={page} pageCount={Math.max(page, Math.ceil((data?.meta.total ?? 0) / WORKSHOP_PAGE_SIZE))} onPage={setPage} total={data?.meta.total} pageSize={WORKSHOP_PAGE_SIZE} label="jobs" />}

      {historyVehicle && (
        <Modal open onClose={() => setHistoryVehicle(null)} title={`Workshop history — ${historyVehicle}`}>
          <WorkshopHistoryPanel vehicleNumber={historyVehicle} />
        </Modal>
      )}

      {customerUpdateJob && (
        <CustomerUpdateDialog key={customerUpdateJob.id} job={customerUpdateJob} onClose={() => setCustomerUpdateJob(null)} />
      )}

      {fieldEdit && (
        <JobFieldDialog
          key={`${fieldEdit.job.id}-${fieldEdit.field}`}
          job={fieldEdit.job}
          field={fieldEdit.field}
          onSave={(id, payload) => updateMutation.mutate({ id, payload })}
          onClose={() => setFieldEdit(null)}
        />
      )}

      {quoteJob && (
        <QuotationPanel
          key={quoteJob.id}
          jobId={quoteJob.id}
          vehicleNumber={quoteJob.vehicle.vehicleNumber}
          onClose={() => setQuoteJob(null)}
        />
      )}
    </Page>
  );
}
