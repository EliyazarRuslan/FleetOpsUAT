'use client';

import { useState, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import ExportButton from '@/components/ui/ExportButton';
import Select from '@/components/ui/Select';
import FAB from '@/components/ui/fab';
import { toast } from '@/components/ui/Toast';
import CreateFollowUpModal from './_components/CreateFollowUpModal';
import EditFollowUpModal from './_components/EditFollowUpModal';
import CancelFollowUpDialog from './_components/CancelFollowUpDialog';
import FollowUpListSection from './_components/FollowUpListSection';
import { listPhase } from './_components/listPhase';
import type { FollowUp, Reason } from './_components/types';

interface ListResponse {
  success: boolean;
  data: FollowUp[];
  meta?: { total: number; page: number; limit: number };
  error?: string;
}

type Scope = 'me' | 'all' | 'done';

const SCOPE_OPTIONS: { label: string; value: Scope }[] = [
  { label: 'My Follow-ups', value: 'me' },
  { label: 'All open', value: 'all' },
  { label: 'Done', value: 'done' },
];

const REASON_FILTER_OPTIONS: { label: string; value: '' | Reason }[] = [
  { label: 'All Reasons', value: '' },
  { label: 'Return Vehicle', value: 'RETURN_VEHICLE' },
  { label: 'Claim Bill', value: 'CLAIM_BILL' },
  { label: 'Voucher Send', value: 'VOUCHER_SEND' },
  { label: 'Quote Chase', value: 'QUOTE_CHASE' },
  { label: 'General', value: 'GENERAL' },
];

function buildParams(scope: Scope, reason: '' | Reason): URLSearchParams {
  const params = new URLSearchParams();
  if (scope === 'me') {
    params.set('cce', 'me');
    params.set('status', 'OPEN');
  } else if (scope === 'all') {
    params.set('status', 'OPEN');
  } else {
    params.set('status', 'DONE');
  }
  if (reason) params.set('reason', reason);
  return params;
}

export default function CceFollowUpsPage() {
  const queryClient = useQueryClient();
  const [scope, setScope] = useState<Scope>('me');
  const [reasonFilter, setReasonFilter] = useState<'' | Reason>('');
  const [showCreate, setShowCreate] = useState(false);
  const [editTarget, setEditTarget] = useState<FollowUp | null>(null);
  const [cancelTarget, setCancelTarget] = useState<FollowUp | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  const filters = useMemo(() => ({ scope, reason: reasonFilter }), [scope, reasonFilter]);

  const {
    data: listData,
    isLoading: listIsLoading,
    isError: listIsError,
    error: listError,
    refetch: listRefetch,
  } = useQuery<ListResponse>({
    queryKey: ['cce-followups', filters],
    queryFn: async () => {
      const params = buildParams(filters.scope, filters.reason);
      const res = await fetch(`/api/cce-followups?${params.toString()}`);
      if (!res.ok) {
        const json = await res.json().catch(() => null);
        throw new Error(json?.error || `HTTP ${res.status}`);
      }
      return res.json();
    },
  });

  const followUps = listData?.data ?? [];

  const doneMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/cce-followups/${id}/done`, { method: 'POST' });
      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        throw new Error(errJson?.error || 'Failed to complete follow-up');
      }
      const json = await res.json().catch(() => null);
      if (!json?.success) {
        throw new Error(json?.error || 'Failed to complete follow-up');
      }
      return json;
    },
    onSuccess: () => {
      toast.success('Follow-up marked done');
      queryClient.invalidateQueries({ queryKey: ['cce-followups'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const cancelMutation = useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason: string }) => {
      const res = await fetch(`/api/cce-followups/${id}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(reason ? { reason } : {}),
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        throw new Error(errJson?.error || 'Failed to cancel follow-up');
      }
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'Failed to cancel follow-up');
      }
      return json;
    },
    onSuccess: () => {
      toast.success('Follow-up cancelled');
      queryClient.invalidateQueries({ queryKey: ['cce-followups'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  function closeCancel() {
    setCancelTarget(null);
    setCancelReason('');
  }

  function openCancel(f: FollowUp) {
    setCancelTarget(f);
    setCancelReason('');
  }

  function confirmCancel() {
    if (!cancelTarget) return;
    cancelMutation.mutate(
      { id: cancelTarget.id, reason: cancelReason.trim() },
      { onSettled: closeCancel },
    );
  }

  const total = listData?.meta?.total ?? followUps.length;
  const isBusy = doneMutation.isPending || cancelMutation.isPending;

  return (
    <div className="space-y-5 animate-fade-in page-container-fluid">
      <PageHeader
        eyebrow="CCE"
        title="Follow-ups"
        description="Outstanding callbacks, claim bills, and voucher chases"
        actions={
          <>
            <ExportButton items={[{ type: 'cce-followups', label: 'CCE Follow-ups' }]} />
            <Button onClick={() => setShowCreate(true)} className="hidden md:inline-flex">
              + New Follow-up
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap overflow-x-auto gap-2 pb-1 scrollbar-none">
        <Select
          value={scope}
          onChange={(e) => setScope(e.target.value as Scope)}
          options={SCOPE_OPTIONS}
          className="shrink-0 w-48"
          aria-label="Scope filter"
        />
        <Select
          value={reasonFilter}
          onChange={(e) => setReasonFilter(e.target.value as '' | Reason)}
          options={REASON_FILTER_OPTIONS}
          className="shrink-0 w-48"
          aria-label="Reason filter"
        />
      </div>

      <FollowUpListSection
        phase={listPhase(listIsLoading, listIsError)}
        error={listError}
        onRetry={() => listRefetch()}
        followUps={followUps}
        total={total}
        showingDone={scope === 'done'}
        onCreate={() => setShowCreate(true)}
        busy={isBusy}
        onEdit={setEditTarget}
        onDone={(f) => doneMutation.mutate(f.id)}
        onCancel={openCancel}
      />

      <FAB label="New Follow-up" onClick={() => setShowCreate(true)} />

      <CreateFollowUpModal
        open={showCreate}
        onClose={() => setShowCreate(false)}
        onCreated={() => {
          setShowCreate(false);
          queryClient.invalidateQueries({ queryKey: ['cce-followups'] });
        }}
      />

      {editTarget && (
        <EditFollowUpModal
          key={editTarget.id}
          followUp={editTarget}
          onClose={() => setEditTarget(null)}
          onSaved={() => {
            setEditTarget(null);
            queryClient.invalidateQueries({ queryKey: ['cce-followups'] });
          }}
        />
      )}

      <CancelFollowUpDialog
        open={!!cancelTarget}
        reason={cancelReason}
        onReasonChange={setCancelReason}
        pending={cancelMutation.isPending}
        onDismiss={closeCancel}
        onConfirm={confirmCancel}
      />
    </div>
  );
}
