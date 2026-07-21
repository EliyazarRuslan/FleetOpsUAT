'use client';

import { useState, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import ExportButton from '@/components/ui/ExportButton';
import Select from '@/components/ui/Select';
import Dialog from '@/components/ui/Dialog';
import Textarea from '@/components/ui/textarea';
import EmptyState from '@/components/ui/EmptyState';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import FAB from '@/components/ui/fab';
import { SkeletonTable } from '@/components/ui/Skeleton';
import { toast } from '@/components/ui/Toast';
import CreateFollowUpModal from './_components/CreateFollowUpModal';
import EditFollowUpModal from './_components/EditFollowUpModal';
import { FollowUpRow, FollowUpCard } from './_components/FollowUpRow';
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

  function confirmCancel() {
    if (!cancelTarget) return;
    cancelMutation.mutate(
      { id: cancelTarget.id, reason: cancelReason.trim() },
      {
        onSettled: () => {
          setCancelTarget(null);
          setCancelReason('');
        },
      },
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

      {listIsLoading ? (
        <SkeletonTable rows={8} cols={7} />
      ) : listIsError ? (
        <ErrorInlineAlert
          message={listError instanceof Error ? listError.message : 'Failed to load follow-ups'}
          action={
            <Button variant="ghost" size="sm" onClick={() => listRefetch()}>
              Retry
            </Button>
          }
        />
      ) : followUps.length === 0 ? (
        <EmptyState
          title="No follow-ups"
          description={
            scope === 'done'
              ? 'No completed follow-ups match the current filters.'
              : 'You have no open follow-ups right now.'
          }
          action={<Button onClick={() => setShowCreate(true)}>+ New Follow-up</Button>}
        />
      ) : (
        <>
          {/* Desktop */}
          <div className="crm-list-table hidden md:block bg-white rounded-2xl border border-neutral-200/80 overflow-visible shadow-sm shadow-neutral-900/[0.03]">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-neutral-100">
                    <th className="label-th px-4 py-3 text-left">Due</th>
                    <th className="label-th px-4 py-3 text-left">Reason</th>
                    <th className="label-th px-4 py-3 text-left">Customer / Code</th>
                    <th className="label-th px-4 py-3 text-left">Linked</th>
                    <th className="label-th px-4 py-3 text-left">Assigned</th>
                    <th className="label-th px-4 py-3 text-left">Notes</th>
                    <th className="label-th px-4 py-3 text-left">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {followUps.map((f) => (
                    <FollowUpRow
                      key={f.id}
                      followUp={f}
                      busy={isBusy}
                      onEdit={() => setEditTarget(f)}
                      onDone={() => doneMutation.mutate(f.id)}
                      onCancel={() => {
                        setCancelTarget(f);
                        setCancelReason('');
                      }}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile */}
          <div className="md:hidden space-y-3">
            {followUps.map((f) => (
              <FollowUpCard
                key={f.id}
                followUp={f}
                busy={isBusy}
                onEdit={() => setEditTarget(f)}
                onDone={() => doneMutation.mutate(f.id)}
                onCancel={() => {
                  setCancelTarget(f);
                  setCancelReason('');
                }}
              />
            ))}
          </div>

          <p className="text-xs text-neutral-400 px-1">{total} follow-up{total === 1 ? '' : 's'}</p>
        </>
      )}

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

      <Dialog
        isOpen={!!cancelTarget}
        onClose={() => {
          if (cancelMutation.isPending) return;
          setCancelTarget(null);
          setCancelReason('');
        }}
        size="sm"
      >
        <div className="p-5 space-y-4">
          <div>
            <h3 className="text-base font-semibold text-charcoal">Cancel follow-up</h3>
            <p className="mt-1 text-sm text-neutral-500">
              Optionally provide a reason. This will be prepended to the notes.
            </p>
          </div>
          <Textarea
            id="cancel-reason"
            label="Reason"
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            placeholder="Optional reason"
            rows={3}
          />
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setCancelTarget(null);
                setCancelReason('');
              }}
              disabled={cancelMutation.isPending}
            >
              Keep open
            </Button>
            <Button
              variant="destructive"
              onClick={confirmCancel}
              loading={cancelMutation.isPending}
            >
              Cancel Follow-up
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
