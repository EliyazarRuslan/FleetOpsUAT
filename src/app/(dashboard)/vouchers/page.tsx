'use client';

import { useState, useMemo, useCallback } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/textarea';
import Dialog from '@/components/ui/Dialog';
import StatCard from '@/components/ui/StatCard';
import EmptyState from '@/components/ui/EmptyState';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import { SkeletonTable } from '@/components/ui/Skeleton';
import { toast } from '@/components/ui/Toast';
import type { Role } from '@/types/auth';
import ExportButton from '@/components/ui/ExportButton';
import IssueVoucherModal from './_components/IssueVoucherModal';
import { VoucherRow, VoucherCard } from './_components/VoucherRow';
import type { Voucher } from './_components/types';

interface ListResponse {
  success: boolean;
  data: Voucher[];
  meta?: { total: number; page: number; limit: number };
  error?: string;
}

interface MeResponse {
  success: boolean;
  data?: { id: number; email: string; full_name: string; role: Role; roles?: Role[] };
}

const TYPE_OPTIONS = [
  { label: 'All Types', value: '' },
  { label: 'Recovery', value: 'RECOVERY' },
  { label: 'Exchange', value: 'EXCHANGE' },
];

const STATUS_OPTIONS = [
  { label: 'All Statuses', value: '' },
  { label: 'Issued', value: 'ISSUED' },
  { label: 'Sent', value: 'SENT' },
  { label: 'Redeemed', value: 'REDEEMED' },
  { label: 'Void', value: 'VOID' },
];

const ISSUE_ROLES = new Set<Role>(['recovery_team', 'cce', 'customer_service', 'super_admin', 'branch_manager']);

function canIssue(roles: Role[]): boolean {
  return roles.some((r) => ISSUE_ROLES.has(r));
}

// react-doctor-disable-next-line react-doctor/no-giant-component -- page orchestrator: filters + table + issue/void modals share query state; sections are already extracted components
export default function VouchersPage() {
  const queryClient = useQueryClient();
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [showIssue, setShowIssue] = useState(false);
  const [voidTarget, setVoidTarget] = useState<{ id: string; ref: string } | null>(null);
  const [voidReason, setVoidReason] = useState('');

  const { data: meData } = useQuery<MeResponse>({
    queryKey: ['auth-me'],
    queryFn: async () => {
      const res = await fetch('/api/auth/me');
      if (!res.ok) throw new Error('Not authenticated');
      return res.json();
    },
    staleTime: 5 * 60_000,
  });
  const meRoles: Role[] = meData?.data
    ? (meData.data.roles && meData.data.roles.length > 0 ? meData.data.roles : [meData.data.role])
    : [];
  const userCanIssue = canIssue(meRoles);

  const filters = useMemo(
    () => ({ type: typeFilter, status: statusFilter }),
    [typeFilter, statusFilter],
  );

  const { data: listData, isLoading: listIsLoading, isError: listIsError, error: listError, refetch: listRefetch } = useQuery<ListResponse>({
    queryKey: ['vouchers', filters],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (filters.type) params.set('type', filters.type);
      if (filters.status) params.set('status', filters.status);
      const res = await fetch(`/api/vouchers?${params.toString()}`);
      if (!res.ok) {
        const json = await res.json().catch(() => null);
        throw new Error(json?.error || `HTTP ${res.status}`);
      }
      return res.json();
    },
  });

  // Memoized so the `?? []` fallback doesn't mint a new array every render
  // and invalidate the stats useMemo below.
  const vouchers = useMemo(() => listData?.data ?? [], [listData]);

  const stats = useMemo(() => {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const todayMs = startOfDay.getTime();
    let issuedToday = 0;
    let sent = 0;
    let redeemed = 0;
    let voided = 0;
    for (const v of vouchers) {
      const t = new Date(v.issued_at).getTime();
      if (Number.isFinite(t) && t >= todayMs) issuedToday += 1;
      if (v.status === 'SENT') sent += 1;
      else if (v.status === 'REDEEMED') redeemed += 1;
      else if (v.status === 'VOID') voided += 1;
    }
    return { issuedToday, sent, redeemed, voided };
  }, [vouchers]);

  const actionMutation = useMutation({
    mutationFn: async ({
      id,
      action,
      body,
    }: {
      id: string;
      action: 'send' | 'redeem' | 'void';
      body?: Record<string, unknown>;
    }) => {
      const res = await fetch(`/api/vouchers/${id}/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!res.ok) {
        const j = await res.json().catch(() => null);
        throw new Error((j as { error?: string } | null)?.error || `Failed to ${action} voucher`);
      }
      const json = await res.json().catch(() => null);
      if (!json?.success) {
        throw new Error(json?.error || `Failed to ${action} voucher`);
      }
      return json;
    },
    onSuccess: (_data, vars) => {
      const label =
        vars.action === 'send' ? 'sent' : vars.action === 'redeem' ? 'redeemed' : 'voided';
      toast.success(`Voucher ${label}`);
      queryClient.invalidateQueries({ queryKey: ['vouchers'] });
    },
    onError: (err: Error) => {
      toast.error(err.message);
    },
  });

  function confirmVoid() {
    if (!voidTarget || !voidReason.trim()) return;
    actionMutation.mutate(
      { id: voidTarget.id, action: 'void', body: { reason: voidReason.trim() } },
      {
        onSettled: () => {
          setVoidTarget(null);
          setVoidReason('');
        },
      },
    );
  }

  const total = listData?.meta?.total ?? vouchers.length;
  const handleSend = useCallback(
    (v: Voucher) => actionMutation.mutate({ id: v.id, action: 'send' }),
    [actionMutation],
  );
  const handleRedeem = useCallback(
    (v: Voucher) => actionMutation.mutate({ id: v.id, action: 'redeem' }),
    [actionMutation],
  );
  const openVoid = useCallback((v: Voucher) => {
    setVoidTarget({ id: v.id, ref: v.voucher_ref });
    setVoidReason('');
  }, []);

  return (
    <div className="space-y-5 animate-fade-in page-container-fluid">
      <PageHeader
        eyebrow="Vouchers"
        title="Vouchers"
        description="Recovery and exchange vouchers issued to customers"
        actions={
          <>
            <ExportButton items={[{ type: 'vouchers', label: 'Vouchers' }]} />
            {userCanIssue && (
              <Button onClick={() => setShowIssue(true)}>+ Issue Voucher</Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard label="Issued today" value={stats.issuedToday} tone="info" />
        <StatCard label="Sent" value={stats.sent} tone="info" />
        <StatCard label="Redeemed" value={stats.redeemed} tone="ready" />
        <StatCard label="Void" value={stats.voided} tone="critical" />
      </div>

      <div className="flex overflow-x-auto gap-2 pb-1 scrollbar-none">
        <Select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          options={TYPE_OPTIONS}
          className="shrink-0 w-44"
          aria-label="Type filter"
        />
        <Select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          options={STATUS_OPTIONS}
          className="shrink-0 w-48"
          aria-label="Status filter"
        />
      </div>

      {listIsLoading ? (
        <SkeletonTable rows={8} cols={7} />
      ) : listIsError ? (
        <ErrorInlineAlert
          message={listError instanceof Error ? listError.message : 'Failed to load vouchers'}
          action={
            <Button variant="ghost" size="sm" onClick={() => listRefetch()}>
              Retry
            </Button>
          }
        />
      ) : vouchers.length === 0 ? (
        <EmptyState
          title="No vouchers yet"
          description={
            typeFilter || statusFilter
              ? 'No vouchers match the current filters.'
              : 'Issue a recovery or exchange voucher to get started.'
          }
          action={
            userCanIssue ? (
              <Button onClick={() => setShowIssue(true)}>+ Issue Voucher</Button>
            ) : undefined
          }
        />
      ) : (
        <>
          {/* Desktop */}
          <div className="crm-list-table hidden md:block bg-white rounded-2xl border border-neutral-200/80 overflow-visible shadow-sm shadow-neutral-900/[0.03]">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-neutral-100">
                    <th className="label-th px-4 py-3 text-left">Voucher</th>
                    <th className="label-th px-4 py-3 text-left">Type</th>
                    <th className="label-th px-4 py-3 text-left">Status</th>
                    <th className="label-th px-4 py-3 text-left">Customer</th>
                    <th className="label-th px-4 py-3 text-left">Vehicle</th>
                    <th className="label-th px-4 py-3 text-left">Amount</th>
                    <th className="label-th px-4 py-3 text-left">Issued</th>
                    <th className="label-th px-4 py-3 text-left">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {vouchers.map((v) => (
                    <VoucherRow
                      key={v.id}
                      voucher={v}
                      busy={actionMutation.isPending}
                      onSend={() => handleSend(v)}
                      onRedeem={() => handleRedeem(v)}
                      onVoid={() => openVoid(v)}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile */}
          <div className="md:hidden space-y-3">
            {vouchers.map((v) => (
              <VoucherCard
                key={v.id}
                voucher={v}
                busy={actionMutation.isPending}
                onSend={() => handleSend(v)}
                onRedeem={() => handleRedeem(v)}
                onVoid={() => openVoid(v)}
              />
            ))}
          </div>

          <p className="text-xs text-neutral-400 px-1">{total} voucher{total === 1 ? '' : 's'}</p>
        </>
      )}

      <IssueVoucherModal
        open={showIssue}
        onClose={() => setShowIssue(false)}
        onCreated={() => {
          setShowIssue(false);
          queryClient.invalidateQueries({ queryKey: ['vouchers'] });
        }}
      />

      <Dialog
        isOpen={!!voidTarget}
        onClose={() => {
          if (actionMutation.isPending) return;
          setVoidTarget(null);
          setVoidReason('');
        }}
        size="sm"
      >
        <div className="p-5 space-y-4">
          <div>
            <h3 className="text-base font-semibold text-charcoal">Void voucher {voidTarget?.ref}</h3>
            <p className="mt-1 text-sm text-neutral-500">Provide a reason for voiding this voucher.</p>
          </div>
          <Textarea
            id="void-reason"
            label="Reason"
            required
            value={voidReason}
            onChange={(e) => setVoidReason(e.target.value)}
            placeholder="Why is this voucher being voided?"
            rows={3}
          />
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setVoidTarget(null);
                setVoidReason('');
              }}
              disabled={actionMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={confirmVoid}
              disabled={!voidReason.trim() || actionMutation.isPending}
              loading={actionMutation.isPending}
            >
              Void Voucher
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
