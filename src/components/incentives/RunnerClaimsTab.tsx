'use client';

import { useCallback, useEffect, useState } from 'react';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import Dialog from '@/components/ui/Dialog';
import StatCard from '@/components/ui/StatCard';
import { formatCurrency } from '@/lib/utils';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import ClaimsTable from './runner-claims/ClaimsTable';
import ClaimDetailView from './runner-claims/ClaimDetailView';
import AmendedFilterChip from './runner-claims/AmendedFilterChip';
import type { ClaimDetail, ClaimListRow } from './runner-claims/types';

// react-doctor-disable-next-line react-doctor/prefer-useReducer -- mixed list/filter/modal state; each useState has independent lifecycle (data fetch vs. UI toggles)
export default function RunnerClaimsTab() {
  const { canDo } = useModulePermissions('incentives');
  // TODO: refactor to useReducer (8 useState — mixed list/selection/reject-flow concerns)
  const [rows, setRows] = useState<ClaimListRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<string>('PENDING');
  const [amendedOnly, setAmendedOnly] = useState(false);
  const [selected, setSelected] = useState<ClaimDetail | null>(null);
  const [actionError, setActionError] = useState('');
  const [confirmReject, setConfirmReject] = useState<ClaimDetail | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [working, setWorking] = useState(false);

  const load = useCallback(async (): Promise<void> => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (status) params.set('status', status);
      if (amendedOnly) params.set('amended', '1');
      const res = await fetch(`/api/runner/submissions?${params}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (json.success) setRows(json.data);
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  }, [status, amendedOnly]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- pre-existing pattern; flagged after react-hooks plugin bump
    void load();
  }, [load]);

  async function openDetail(id: number): Promise<void> {
    setActionError('');
    try {
      const res = await fetch(`/api/runner/submissions/${id}`);
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        setActionError((j as { error?: string }).error || 'Failed to load claim');
        return;
      }
      const json = await res.json();
      if (json.success) setSelected(json.data);
      else setActionError(json.error || 'Failed to load claim');
    } catch {
      setActionError('Failed to load claim');
    }
  }

  async function approve(id: number): Promise<void> {
    setWorking(true);
    setActionError('');
    try {
      const res = await fetch(`/api/runner/submissions/${id}/approve`, { method: 'POST' });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error || 'Approve failed');
      }
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Approve failed');
      setSelected(null);
      await load();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Approve failed');
    } finally {
      setWorking(false);
    }
  }

  async function reject(): Promise<void> {
    if (!confirmReject) return;
    setWorking(true);
    setActionError('');
    try {
      const res = await fetch(`/api/runner/submissions/${confirmReject.id}/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: rejectReason.trim() }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error || 'Reject failed');
      }
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Reject failed');
      setConfirmReject(null);
      setRejectReason('');
      setSelected(null);
      await load();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Reject failed');
    } finally {
      setWorking(false);
    }
  }

  const stats = {
    pending: rows.filter((r) => r.approvalStatus === 'PENDING').length,
    approved: rows.filter((r) => r.approvalStatus === 'APPROVED').length,
    totalPending: rows
      .filter((r) => r.approvalStatus === 'PENDING')
      .reduce((s, r) => s + (r.tripAllowanceTotal ?? 0), 0),
  };

  return (
    <div className="space-y-4">
      <div className="signature-stats grid grid-cols-2 md:grid-cols-3 gap-4">
        <StatCard title="Pending" value={stats.pending} icon="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" color="yellow" />
        <StatCard title="Approved" value={stats.approved} icon="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" color="green" />
        <StatCard title="Pending total" value={formatCurrency(stats.totalPending)} icon="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" color="orange" />
      </div>

      {actionError && (
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-[var(--status-danger-bg)] border border-[var(--status-danger-border)] rounded-xl text-sm font-medium text-[var(--status-danger-fg)]">
          <span>{actionError}</span>
          <Button variant="ghost" size="compact" onClick={() => setActionError('')} className="shrink-0 text-red-400 hover:text-[var(--status-danger-fg)]" aria-label="Dismiss error">
            <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
          </Button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          options={[
            { label: 'All', value: '' },
            { label: 'Pending', value: 'PENDING' },
            { label: 'Approved', value: 'APPROVED' },
            { label: 'Rejected', value: 'REJECTED' },
          ]}
          className="w-48"
        />
        <AmendedFilterChip active={amendedOnly} onToggle={() => setAmendedOnly((v) => !v)} />
      </div>

      <ClaimsTable rows={rows} loading={loading} onReview={(id) => void openDetail(id)} />

      <Dialog
        isOpen={!!selected}
        onClose={() => setSelected(null)}
        variant="modal"
        size="lg"
        header={
          selected ? (
            <h2 className="truncate text-base font-semibold text-ink">
              Claim #{selected.id} · {selected.job.vehicleNumber ?? '—'}
            </h2>
          ) : undefined
        }
      >
        {selected && (
          <div className="px-6 py-5">
            <ClaimDetailView
              claim={selected}
              working={working}
              canDo={canDo}
              onApprove={() => void approve(selected.id)}
              onReject={() => {
                setRejectReason('');
                setConfirmReject(selected);
              }}
            />
          </div>
        )}
      </Dialog>

      <Dialog
        isOpen={!!confirmReject}
        onClose={() => setConfirmReject(null)}
        variant="modal"
        size="sm"
        header={<h2 className="text-base font-semibold text-ink">Reject claim</h2>}
      >
        <div className="px-6 py-5 space-y-4">
          <p className="text-sm text-neutral-600">Reason is shown to runner.</p>
          <textarea
            aria-label="Rejection reason"
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            rows={4}
            maxLength={500}
            placeholder="e.g. Expense receipt unclear — please resubmit with clearer photo."
            className="w-full resize-y rounded-md border border-neutral-200 bg-surface-raised p-3 text-sm"
          />
          <div className="flex justify-end gap-2 border-t border-neutral-100 pt-4">
            <Button
              variant="outline"
              onClick={() => setConfirmReject(null)}
              disabled={working}
              aria-label={`Cancel rejection of claim #${confirmReject?.id ?? ''}`}
            >
              Cancel
            </Button>
            <Button
              variant="accent"
              onClick={() => void reject()}
              loading={working}
              disabled={working || !rejectReason.trim() || !canDo('ccr-reject')}
              title={canDo('ccr-reject') ? undefined : 'Not permitted for your role'}
              className="bg-red-600 text-white hover:bg-red-700"
              aria-label={`Confirm rejection of claim #${confirmReject?.id ?? ''} · ${confirmReject?.job.vehicleNumber ?? 'Unknown vehicle'}`}
            >
              Reject claim
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
