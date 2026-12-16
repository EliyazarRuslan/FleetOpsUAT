'use client';

import { useState, useMemo, useCallback } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import Page from '@/components/ui/Page';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import StatStrip from '@/components/ui/stat/StatStrip';
import { toast } from '@/components/ui/Toast';
import ExportButton from '@/components/ui/ExportButton';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import IssueVoucherModal from './_components/IssueVoucherModal';
import VoucherListSection from './_components/VoucherListSection';
import { listPhase } from './_components/listPhase';
import VoidVoucherDialog, { type VoidTarget } from './_components/VoidVoucherDialog';
import type { Voucher } from './_components/types';

interface ListResponse {
  success: boolean;
  data: Voucher[];
  meta?: { total: number; page: number; limit: number };
  error?: string;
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

const ACTION_LABEL = { send: 'sent', redeem: 'redeemed', void: 'voided' } as const;

// react-doctor-disable-next-line react-doctor/no-giant-component -- page orchestrator: filters + table + issue/void modals share query state; sections are already extracted components
export default function VouchersPage() {
  const queryClient = useQueryClient();
  const { canDo } = useModulePermissions('vouchers');
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [showIssue, setShowIssue] = useState(false);
  const [voidTarget, setVoidTarget] = useState<VoidTarget | null>(null);
  const [voidReason, setVoidReason] = useState('');

  const userCanIssue = canDo('issue');
  const userCanExport = canDo('export');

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
      toast.success(`Voucher ${ACTION_LABEL[vars.action]}`);
      queryClient.invalidateQueries({ queryKey: ['vouchers'] });
    },
    onError: (err: Error) => {
      toast.error(err.message);
    },
  });

  function closeVoid() {
    setVoidTarget(null);
    setVoidReason('');
  }

  function confirmVoid() {
    if (!voidTarget || !voidReason.trim()) return;
    actionMutation.mutate(
      { id: voidTarget.id, action: 'void', body: { reason: voidReason.trim() } },
      { onSettled: closeVoid },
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
    <Page>
      <PageHeader
        title="Vouchers"
        description="Recovery and exchange vouchers issued to customers"
        actions={
          <>
            <ExportButton
              loadedCount={vouchers.length}
              totalCount={listData?.meta?.total}
              items={[{ type: 'vouchers', label: 'Vouchers' }]}
              disabled={!userCanExport}
              title={userCanExport ? undefined : 'Not permitted for your role'}
            />
            {userCanIssue && (
              <Button onClick={() => setShowIssue(true)}>+ Issue voucher</Button>
            )}
          </>
        }
      />

      <StatStrip
        items={[
          { label: 'Issued today', value: stats.issuedToday, tone: 'info' },
          { label: 'Sent', value: stats.sent, tone: 'info' },
          { label: 'Redeemed', value: stats.redeemed, tone: 'success' },
          { label: 'Void', value: stats.voided, tone: 'danger' },
        ]}
      />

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

      <VoucherListSection
        phase={listPhase(listIsLoading, listIsError)}
        error={listError}
        onRetry={() => listRefetch()}
        vouchers={vouchers}
        total={total}
        hasFilters={Boolean(typeFilter || statusFilter)}
        canIssue={userCanIssue}
        onIssue={() => setShowIssue(true)}
        busy={actionMutation.isPending}
        canDo={canDo}
        onSend={handleSend}
        onRedeem={handleRedeem}
        onVoid={openVoid}
      />

      <IssueVoucherModal
        open={showIssue}
        onClose={() => setShowIssue(false)}
        onCreated={() => {
          setShowIssue(false);
          queryClient.invalidateQueries({ queryKey: ['vouchers'] });
        }}
      />

      <VoidVoucherDialog
        target={voidTarget}
        reason={voidReason}
        onReasonChange={setVoidReason}
        pending={actionMutation.isPending}
        canVoid={canDo('void')}
        onDismiss={closeVoid}
        onConfirm={confirmVoid}
      />
    </Page>
  );
}
