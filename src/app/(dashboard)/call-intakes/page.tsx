'use client';

import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import Page from '@/components/ui/Page';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import FAB from '@/components/ui/fab';
import { toast } from '@/components/ui/Toast';
import CreateIntakeModal from './_components/CreateIntakeModal';
import ClassifyModal from './_components/ClassifyModal';
import RouteModal from './_components/RouteModal';
import IntakeListSection from './_components/IntakeListSection';
import CloseIntakeDialog from './_components/CloseIntakeDialog';
import type { Intake, IntakeStatus } from './_components/types';

interface ListResponse {
  success: boolean;
  data: Intake[];
  meta?: { total: number; page: number; limit: number };
  error?: string;
}

type StatusFilter = '' | IntakeStatus;

const STATUS_OPTIONS: { label: string; value: StatusFilter }[] = [
  { label: 'All statuses', value: '' },
  { label: 'Open', value: 'OPEN' },
  { label: 'Routed', value: 'ROUTED' },
  { label: 'Closed', value: 'CLOSED' },
];

const SCOPE_OPTIONS = [
  { label: 'My intakes', value: 'me' },
  { label: 'All intakes', value: 'all' },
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
    <Page>
      <PageHeader
        title="Call Intakes"
        description="Record customer contact (call, SMS, email, WhatsApp), classify, and route to jobs or breakdowns"
        actions={
          <Button onClick={() => setShowCreate(true)} className="hidden md:inline-flex">
            + New intake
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

      <IntakeListSection
        intakes={intakes}
        total={total}
        isLoading={isLoading}
        isError={isError}
        error={error}
        onRetry={() => refetch()}
        onCreate={() => setShowCreate(true)}
        rowProps={rowProps}
      />

      <FAB label="New intake" onClick={() => setShowCreate(true)} />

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

      <CloseIntakeDialog
        open={!!closeTarget}
        pending={closeMutation.isPending}
        plate={closeTarget?.vehicle_number}
        onClose={() => setCloseTarget(null)}
        onConfirm={() => closeTarget && closeMutation.mutate(closeTarget.id)}
      />
    </Page>
  );
}
