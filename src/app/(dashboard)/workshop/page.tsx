'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import PageHeader from '@/components/ui/PageHeader';
import ExportButton from '@/components/ui/ExportButton';
import Button from '@/components/ui/Button';
import QuotationPanel from './_components/QuotationPanel';
import WorkshopSummary from './_components/WorkshopSummary';
import WorkshopToolbar from './_components/WorkshopToolbar';
import CheckInForm from './_components/CheckInForm';
import WorkshopJobsList from './_components/WorkshopJobsList';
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
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [groupBy, setGroupBy] = useState<GroupBy>('');
  const [quoteJob, setQuoteJob] = useState<WorkshopJob | null>(null);
  const [historyVehicle, setHistoryVehicle] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const trimmedSearch = search.trim();
  const { data, isLoading, isError, error, refetch } = useQuery<{ success: boolean; data: WorkshopJob[] }>({
    queryKey: ['workshop', trimmedSearch, statusFilter],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (trimmedSearch) params.set('q', trimmedSearch);
      if (statusFilter) params.set('status', statusFilter);
      // When searching, include completed/cancelled jobs too so users can find any job
      if (trimmedSearch) params.set('includeCompleted', '1');
      const qs = params.toString();
      const res = await fetch(`/api/workshop${qs ? '?' + qs : ''}`);
      if (!res.ok) {
        throw new Error(`Failed to load workshop jobs (${res.status})`);
      }
      return res.json();
    },
    retry: 1,
    retryDelay: 1000,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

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
      setShowCreate(false);
      setVehicleNumber(''); setWorkshopName(''); setRepairType('SERVICING'); setMileageIn(''); setWsNotes('');
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, payload }: { id: string; payload: Record<string, unknown> }) => {
      const res = await fetch(`/api/workshop?id=${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error); }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['workshop'] });
      queryClient.invalidateQueries({ queryKey: ['fleet'] });
      queryClient.invalidateQueries({ queryKey: ['command-center'] });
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
    <div className="space-y-5 animate-fade-in">
      <PageHeader
        eyebrow="Workshop"
        title="Workshop job tracker"
        description={workshopDescription({ isError, isLoading, hasData, isFiltering, count: jobs.length })}
        actions={
          <>
            <ExportButton
              items={[{ type: 'workshop', label: 'Workshop Jobs' }]}
              disabled={!canDo('export')}
              title={notPermitted(canDo('export'))}
            />
            <Button
              onClick={() => setShowCreate(true)}
              disabled={!canCheckIn}
              title={notPermitted(canCheckIn)}
            >
              + Check In Vehicle
            </Button>
          </>
        }
      />

      <WorkshopSummary />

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
        }}
        onRetry={() => refetch()}
        onClearFilters={clearFilters}
        onCheckIn={() => setShowCreate(true)}
      />

      {historyVehicle && (
        <Modal open onClose={() => setHistoryVehicle(null)} title={`Workshop history — ${historyVehicle}`}>
          <WorkshopHistoryPanel vehicleNumber={historyVehicle} />
        </Modal>
      )}

      {quoteJob && (
        <QuotationPanel
          key={quoteJob.id}
          jobId={quoteJob.id}
          vehicleNumber={quoteJob.vehicle.vehicleNumber}
          onClose={() => setQuoteJob(null)}
        />
      )}
    </div>
  );
}
