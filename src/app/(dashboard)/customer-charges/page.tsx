'use client';

import { useCallback, useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import { monthSg } from '@/lib/sgTime';
import StatCard from '@/components/ui/StatCard';
import EmptyState from '@/components/ui/EmptyState';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import { SkeletonTable } from '@/components/ui/Skeleton';
import FAB from '@/components/ui/fab';
import { toast } from '@/components/ui/Toast';
import ExportButton from '@/components/ui/ExportButton';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import ChargeFormModal from './_components/ChargeFormModal';
import ReasonDialog from './_components/ReasonDialog';
import ChargesTable from './_components/ChargesTable';
import ClaimsTab from './_components/ClaimsTab';
import {
  CATEGORY_OPTIONS,
  STATUS_OPTIONS,
  type ChargeStatus,
  type CustomerCharge,
} from './_components/types';

interface ChargesResponse {
  success: boolean;
  data: CustomerCharge[];
  meta?: { total: number; page: number; limit: number };
  error?: string;
}

type ReasonAction = 'WAIVE' | 'DISPUTE';

export default function CustomerChargesPage() {
  const queryClient = useQueryClient();
  const { canCreate, canDo } = useModulePermissions('customer-charges');

  const [status, setStatus] = useState<ChargeStatus | ''>('');
  const [category, setCategory] = useState('');
  const [customerCode, setCustomerCode] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const [activeTab, setActiveTab] = useState<'charges' | 'claims'>('charges');

  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<CustomerCharge | null>(null);
  const [reasonTarget, setReasonTarget] = useState<{ charge: CustomerCharge; action: ReasonAction } | null>(null);

  const queryKey = ['customer-charges', { status, category, customerCode, from, to }] as const;

  const { data, isPending, isError, error, refetch, isFetching } = useQuery<ChargesResponse>({
    queryKey,
    queryFn: async () => {
      const params = new URLSearchParams();
      if (status) params.set('status', status);
      if (category) params.set('category', category);
      if (customerCode.trim()) params.set('customerCode', customerCode.trim());
      if (from) params.set('from', from);
      if (to) params.set('to', to);
      params.set('limit', '100');

      const res = await fetch(`/api/customer-charges?${params.toString()}`);
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error || `HTTP ${res.status}`);
      }
      let json: ChargesResponse;
      try {
        json = (await res.json()) as ChargesResponse;
      } catch {
        throw new Error(`HTTP ${res.status}`);
      }
      if (!res.ok || !json.success) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      return json;
    },
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  // Memoized so the `?? []` fallback doesn't mint a new array every render
  // and invalidate the stats useMemo below.
  const charges = useMemo(() => data?.data ?? [], [data]);

  // Stat cards — DRAFT / SENT / PAID this month / WAIVED+DISPUTED this month.
  const stats = useMemo(() => {
    const month = monthSg();
    const inThisMonth = (d: Date) => monthSg(d) === month;
    let draft = 0;
    let sent = 0;
    let paidThisMonth = 0;
    let exceptionsThisMonth = 0;
    for (const c of charges) {
      if (c.status === 'DRAFT') draft += 1;
      else if (c.status === 'SENT') sent += 1;
      else if (c.status === 'PAID') {
        const ref = c.paid_at ? new Date(c.paid_at) : new Date(c.updated_at);
        if (inThisMonth(ref)) paidThisMonth += 1;
      } else if (c.status === 'WAIVED' || c.status === 'DISPUTED') {
        const ref = new Date(c.updated_at);
        if (inThisMonth(ref)) exceptionsThisMonth += 1;
      }
    }
    return { draft, sent, paidThisMonth, exceptionsThisMonth };
  }, [charges]);

  /* ----------------------- transition mutations ----------------------- */

  type TransitionVars = { id: string; path: 'send' | 'paid' | 'waive' | 'dispute'; body?: Record<string, unknown>; successMsg: string };

  const transition = useMutation({
    mutationFn: async ({ id, path, body }: TransitionVars) => {
      const res = await fetch(`/api/customer-charges/${id}/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body ?? {}),
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error((errJson as { error?: string }).error || 'Action failed');
      }
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Action failed');
      return json;
    },
    onSuccess: (_data, vars) => {
      toast.success(vars.successMsg);
      setReasonTarget(null);
      queryClient.invalidateQueries({ queryKey: ['customer-charges'] });
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : 'Action failed');
    },
  });

  const send = useCallback((c: CustomerCharge) => {
    transition.mutate({ id: c.id, path: 'send', successMsg: `${c.charge_ref} sent` });
  }, [transition]);

  const markPaid = useCallback((c: CustomerCharge) => {
    transition.mutate({ id: c.id, path: 'paid', successMsg: `${c.charge_ref} marked paid` });
  }, [transition]);

  const submitReason = useCallback((reason: string) => {
    if (!reasonTarget) return;
    const path = reasonTarget.action === 'WAIVE' ? 'waive' : 'dispute';
    transition.mutate({
      id: reasonTarget.charge.id,
      path,
      body: { reason },
      successMsg: `${reasonTarget.charge.charge_ref} ${path === 'waive' ? 'waived' : 'disputed'}`,
    });
  }, [reasonTarget, transition]);

  return (
    <div className="space-y-5 animate-fade-in page-container-fluid">
      <PageHeader
        eyebrow="Finance"
        title="Customer Charges"
        description="Charges and claims billed to customers"
        actions={
          <>
            <ExportButton
              items={[{ type: 'customer-charges', label: 'Customer Charges' }]}
              disabled={!canDo('export')}
              title={canDo('export') ? undefined : 'Not permitted for your role'}
            />
            {canCreate && (
              <Button onClick={() => { setEditing(null); setShowForm(true); }} className="hidden md:inline-flex">
                + New Charge
              </Button>
            )}
          </>
        }
      />

      <div role="tablist" aria-label="Customer charges sections" className="flex gap-1 border-b border-neutral-200">
        <TabButton active={activeTab === 'charges'} onClick={() => setActiveTab('charges')}>
          Charges
        </TabButton>
        <TabButton active={activeTab === 'claims'} onClick={() => setActiveTab('claims')}>
          Field Claims
        </TabButton>
      </div>

      {activeTab === 'claims' ? (
        <ClaimsTab />
      ) : (
        <>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard
          title="Drafts"
          value={stats.draft}
          icon="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
          color="blue"
        />
        <StatCard
          title="Sent"
          value={stats.sent}
          icon="M3 8l7.89 5.26a2 2 0 002.22 0L21 8m-9 13H5a2 2 0 01-2-2V5a2 2 0 012-2h14a2 2 0 012 2v14a2 2 0 01-2 2z"
          color="orange"
        />
        <StatCard
          title="Paid (this month)"
          value={stats.paidThisMonth}
          icon="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
          color="green"
        />
        <StatCard
          title="Waived / Disputed"
          value={stats.exceptionsThisMonth}
          icon="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
          color="red"
        />
      </div>

      <div className="flex flex-wrap gap-2 items-end">
        <Select
          value={status}
          onChange={(e) => setStatus(e.target.value as ChargeStatus | '')}
          options={STATUS_OPTIONS.map((s) => ({ label: s.label, value: s.value }))}
          className="w-40"
        />
        <Select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          options={[
            { label: 'All Categories', value: '' },
            ...CATEGORY_OPTIONS.map((c) => ({ label: c.label, value: c.value })),
          ]}
          className="w-56"
        />
        <Input
          value={customerCode}
          onChange={(e) => setCustomerCode(e.target.value)}
          placeholder="Customer code…"
          className="w-44"
          aria-label="Filter by customer code"
        />
        <Input
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
          className="w-40"
          aria-label="From date"
        />
        <Input
          type="date"
          value={to}
          onChange={(e) => setTo(e.target.value)}
          className="w-40"
          aria-label="To date"
        />
        {(status || category || customerCode || from || to) && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => { setStatus(''); setCategory(''); setCustomerCode(''); setFrom(''); setTo(''); }}
          >
            Clear filters
          </Button>
        )}
      </div>

      {isError && (
        <ErrorInlineAlert
          message={error instanceof Error ? error.message : 'Failed to load customer charges'}
          action={<Button variant="ghost" size="compact" onClick={() => refetch()}>Retry</Button>}
        />
      )}

      {isPending ? (
        <SkeletonTable rows={8} cols={9} />
      ) : charges.length === 0 ? (
        <EmptyState
          title="No customer charges"
          description={status || category || customerCode || from || to
            ? 'No charges match the current filters.'
            : 'Create the first charge to start billing customers for claims, passthroughs, or misc costs.'}
          action={
            canCreate ? (
              <Button onClick={() => { setEditing(null); setShowForm(true); }}>
                + New Charge
              </Button>
            ) : undefined
          }
        />
      ) : (
        <ChargesTable
          charges={charges}
          busy={transition.isPending || isFetching}
          canDo={canDo}
          onEdit={(c) => { setEditing(c); setShowForm(true); }}
          onSend={send}
          onMarkPaid={markPaid}
          onWaive={(c) => setReasonTarget({ charge: c, action: 'WAIVE' })}
          onDispute={(c) => setReasonTarget({ charge: c, action: 'DISPUTE' })}
        />
      )}

      {canCreate && (
        <FAB label="New Charge" onClick={() => { setEditing(null); setShowForm(true); }} />
      )}

      <ChargeFormModal
        open={showForm}
        charge={editing}
        onClose={() => { setShowForm(false); setEditing(null); }}
      />

      <ReasonDialog
        open={reasonTarget !== null}
        title={reasonTarget?.action === 'WAIVE' ? 'Waive charge' : 'Dispute charge'}
        description={
          reasonTarget?.action === 'WAIVE'
            ? 'Provide a reason for waiving this charge. This is a terminal status.'
            : 'Provide a reason for disputing this charge.'
        }
        submitLabel={reasonTarget?.action === 'WAIVE' ? 'Waive' : 'Dispute'}
        destructive={reasonTarget?.action === 'WAIVE'}
        pending={transition.isPending}
        onClose={() => setReasonTarget(null)}
        onSubmit={submitReason}
      />
        </>
      )}
    </div>
  );
}

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`interactive -mb-px border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors ${
        active
          ? 'border-[var(--color-primary)] text-[var(--color-neutral-800)]'
          : 'border-transparent text-neutral-500 hover:text-neutral-700'
      }`}
    >
      {children}
    </button>
  );
}
