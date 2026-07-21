'use client';

import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import Dialog from '@/components/ui/Dialog';
import EmptyState from '@/components/ui/EmptyState';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import FAB from '@/components/ui/fab';
import { SkeletonTable } from '@/components/ui/Skeleton';
import { toast } from '@/components/ui/Toast';
import CreateIntakeModal from './_components/CreateIntakeModal';
import ClassifyModal from './_components/ClassifyModal';
import RouteModal from './_components/RouteModal';
import { IntakeRow, IntakeCard } from './_components/IntakeRow';
import type { Intake, IntakeStatus } from './_components/types';

interface ListResponse {
  success: boolean;
  data: Intake[];
  meta?: { total: number; page: number; limit: number };
  error?: string;
}

type StatusFilter = '' | IntakeStatus;

const STATUS_OPTIONS: { label: string; value: StatusFilter }[] = [
  { label: 'All Statuses', value: '' },
  { label: 'Open', value: 'OPEN' },
  { label: 'Routed', value: 'ROUTED' },
  { label: 'Closed', value: 'CLOSED' },
];

const SCOPE_OPTIONS = [
  { label: 'My Intakes', value: 'me' },
  { label: 'All Intakes', value: 'all' },
];

export default function CallIntakesPage() {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('OPEN');
  const [scope, setScope] = useState<'me' | 'all'>('all');
  const [showCreate, setShowCreate] = useState(false);
  const [classifyTarget, setClassifyTarget] = useState<Intake | null>(null);
  const [routeTarget, setRouteTarget] = useState<Intake | null>(null);
  const [closeTarget, setCloseTarget] = useState<Intake | null>(null);

  const {
    data: listData,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery<ListResponse>({
    queryKey: ['call-intakes', statusFilter, scope],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (statusFilter) params.set('status', statusFilter);
      if (scope === 'me') params.set('cce', 'me');
      const res = await fetch(`/api/call-intakes?${params.toString()}`);
      if (!res.ok) {
        const json = await res.json().catch(() => null);
        throw new Error(json?.error || `HTTP ${res.status}`);
      }
      return res.json();
    },
  });

  const intakes = listData?.data ?? [];

  function invalidate() {
    queryClient.invalidateQueries({ queryKey: ['call-intakes'] });
  }

  const closeMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/call-intakes/${id}/close`, { method: 'POST' });
      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        throw new Error(errJson?.error || 'Failed to close intake');
      }
      const json = await res.json().catch(() => null);
      if (!json?.success) {
        throw new Error(json?.error || 'Failed to close intake');
      }
      return json;
    },
    onSuccess: () => {
      toast.success('Intake closed');
      invalidate();
    },
    onError: (err: Error) => toast.error(err.message),
    onSettled: () => setCloseTarget(null),
  });

  const total = listData?.meta?.total ?? intakes.length;
  const busy = closeMutation.isPending;

  const rowProps = (intake: Intake) => ({
    intake,
    busy,
    onClassify: () => setClassifyTarget(intake),
    onRoute: () => setRouteTarget(intake),
    onCloseIntake: () => setCloseTarget(intake),
  });

  return (
    <div className="space-y-5 animate-fade-in page-container-fluid">
      <PageHeader
        eyebrow="CCE"
        title="Call Intakes"
        description="Record customer contact (call, SMS, email, WhatsApp), classify, and route to jobs or breakdowns"
        actions={
          <Button onClick={() => setShowCreate(true)} className="hidden md:inline-flex">
            + New Intake
          </Button>
        }
      />

      <div className="flex flex-wrap overflow-x-auto gap-2 pb-1 scrollbar-none">
        <Select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
          options={STATUS_OPTIONS}
          className="shrink-0 w-44"
          aria-label="Status filter"
        />
        <Select
          value={scope}
          onChange={(e) => setScope(e.target.value as 'me' | 'all')}
          options={SCOPE_OPTIONS}
          className="shrink-0 w-44"
          aria-label="Scope filter"
        />
      </div>

      {isLoading ? (
        <SkeletonTable rows={8} cols={8} />
      ) : isError ? (
        <ErrorInlineAlert
          message={error instanceof Error ? error.message : 'Failed to load intakes'}
          action={
            <Button variant="ghost" size="sm" onClick={() => refetch()}>
              Retry
            </Button>
          }
        />
      ) : intakes.length === 0 ? (
        <EmptyState
          title="No intakes"
          description="No customer intakes match the current filters."
          action={<Button onClick={() => setShowCreate(true)}>+ New Intake</Button>}
        />
      ) : (
        <>
          {/* Desktop */}
          <div className="crm-list-table hidden md:block bg-white rounded-2xl border border-neutral-200/80 overflow-visible shadow-sm shadow-neutral-900/[0.03]">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-neutral-100">
                    <th className="label-th px-4 py-3 text-left">Received</th>
                    <th className="label-th px-4 py-3 text-left">Channel</th>
                    <th className="label-th px-4 py-3 text-left">Customer</th>
                    <th className="label-th px-4 py-3 text-left">Vehicle</th>
                    <th className="label-th px-4 py-3 text-left">Classification</th>
                    <th className="label-th px-4 py-3 text-left">Status</th>
                    <th className="label-th px-4 py-3 text-left">Notes</th>
                    <th className="label-th px-4 py-3 text-left">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {intakes.map((intake) => (
                    <IntakeRow key={intake.id} {...rowProps(intake)} />
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile */}
          <div className="md:hidden space-y-3">
            {intakes.map((intake) => (
              <IntakeCard key={intake.id} {...rowProps(intake)} />
            ))}
          </div>

          <p className="text-xs text-neutral-400 px-1">
            {total} intake{total === 1 ? '' : 's'}
          </p>
        </>
      )}

      <FAB label="New Intake" onClick={() => setShowCreate(true)} />

      <CreateIntakeModal
        open={showCreate}
        onClose={() => setShowCreate(false)}
        onCreated={() => {
          setShowCreate(false);
          invalidate();
        }}
      />

      {classifyTarget && (
        <ClassifyModal
          key={classifyTarget.id}
          intake={classifyTarget}
          onClose={() => setClassifyTarget(null)}
          onSaved={() => {
            setClassifyTarget(null);
            invalidate();
          }}
        />
      )}

      {routeTarget && (
        <RouteModal
          key={routeTarget.id}
          intake={routeTarget}
          onClose={() => setRouteTarget(null)}
          onRouted={() => {
            setRouteTarget(null);
            invalidate();
          }}
        />
      )}

      <Dialog
        isOpen={!!closeTarget}
        onClose={() => {
          if (closeMutation.isPending) return;
          setCloseTarget(null);
        }}
        size="sm"
      >
        <div className="p-5 space-y-4">
          <div>
            <h3 className="text-base font-semibold text-charcoal">Close intake</h3>
            <p className="mt-1 text-sm text-neutral-500">
              Close this intake without routing? This marks it CLOSED and it cannot be edited
              afterwards.
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => setCloseTarget(null)}
              disabled={closeMutation.isPending}
            >
              Keep open
            </Button>
            <Button
              variant="destructive"
              onClick={() => closeTarget && closeMutation.mutate(closeTarget.id)}
              loading={closeMutation.isPending}
            >
              Close Intake
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
