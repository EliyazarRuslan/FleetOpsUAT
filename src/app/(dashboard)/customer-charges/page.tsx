'use client';

import { useCallback, useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import { monthSg } from '@/lib/sgTime';
import FAB from '@/components/ui/fab';
import { toast } from '@/components/ui/Toast';
import ExportButton from '@/components/ui/ExportButton';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import ChargeFormModal from './_components/ChargeFormModal';
import ClaimsTab from './_components/ClaimsTab';
import {
  ChargeFilterBar,
  ChargeReasonDialog,
  ChargeStatCards,
  ChargesListSection,
  type ReasonTarget,
} from './_components/ChargesPageSections';
import { useChargeFilters } from './_components/useChargeFilters';
import type { CustomerCharge } from './_components/types';

interface ChargesResponse {
  success: boolean;
  data: CustomerCharge[];
  meta?: { total: number; page: number; limit: number };
  error?: string;
}

export default function CustomerChargesPage() {
  const queryClient = useQueryClient();
  const { canCreate, canDo } = useModulePermissions('customer-charges');

  const filters = useChargeFilters();
  const { status, category, customerCode, from, to } = filters;

  const [activeTab, setActiveTab] = useState<'charges' | 'claims'>('charges');

  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<CustomerCharge | null>(null);
  const [reasonTarget, setReasonTarget] = useState<ReasonTarget | null>(null);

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

  const openNew = () => { setEditing(null); setShowForm(true); };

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
              <Button onClick={openNew} className="hidden md:inline-flex">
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
      <ChargeStatCards stats={stats} />

      <ChargeFilterBar f={filters} />

      <ChargesListSection
        query={{ isPending, isError, error, refetch }}
        charges={charges}
        hasFilters={filters.hasFilters}
        busy={transition.isPending || isFetching}
        canDo={canDo}
        onNew={canCreate ? openNew : undefined}
        onEdit={(c) => { setEditing(c); setShowForm(true); }}
        onSend={send}
        onMarkPaid={markPaid}
        onWaive={(c) => setReasonTarget({ charge: c, action: 'WAIVE' })}
        onDispute={(c) => setReasonTarget({ charge: c, action: 'DISPUTE' })}
      />

      {canCreate && (
        <FAB label="New Charge" onClick={openNew} />
      )}

      <ChargeFormModal
        open={showForm}
        charge={editing}
        onClose={() => { setShowForm(false); setEditing(null); }}
      />

      <ChargeReasonDialog
        target={reasonTarget}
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
