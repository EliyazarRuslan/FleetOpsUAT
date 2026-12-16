'use client';

import { useCallback, useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import Page from '@/components/ui/Page';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import Tabs, { type TabItem } from '@/components/ui/tabs';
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

type SectionTab = 'charges' | 'claims';

const SECTION_TABS: TabItem<SectionTab>[] = [
  { id: 'charges', label: 'Charges' },
  { id: 'claims', label: 'Field claims' },
];

export default function CustomerChargesPage() {
  const queryClient = useQueryClient();
  const { canCreate, canDo } = useModulePermissions('customer-charges');

  const filters = useChargeFilters();
  const { status, category, customerCode, from, to } = filters;

  const [activeTab, setActiveTab] = useState<SectionTab>('charges');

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
    <Page>
      <PageHeader
        title="Customer Charges"
        description="Charges and claims billed to customers"
        actions={
          <>
            <ExportButton
              loadedCount={charges.length}
              totalCount={data?.meta?.total}
              items={[{ type: 'customer-charges', label: 'Customer charges' }]}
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

      <Tabs
        items={SECTION_TABS}
        value={activeTab}
        onChange={setActiveTab}
        ariaLabel="Customer charges sections"
      />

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
    </Page>
  );
}
