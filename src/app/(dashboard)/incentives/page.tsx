'use client';

import { useState, useEffect, useCallback } from 'react';
import StatCard from '@/components/ui/StatCard';
import StatusBadge from '@/components/ui/StatusBadge';
import Modal from '@/components/ui/modal';
import FAB from '@/components/ui/fab';
import ResponsiveTable, { type ResponsiveColumn } from '@/components/ui/ResponsiveTable';
import { formatCurrency } from '@/lib/utils';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Field from '@/components/ui/Field';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import RunnerClaimsTab from '@/components/incentives/RunnerClaimsTab';
import BreakdownClaimsTab from '@/components/incentives/BreakdownClaimsTab';

interface Incentive {
  id: number;
  user_id: number;
  user_name: string;
  incentive_type: string;
  wo_num: string | null;
  recovery_id: number | null;
  amount: number;
  description: string | null;
  status: string;
  approved_by: string | null;
  approved_at: string | null;
  paid_at: string | null;
  period_month: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
}

const STATUSES = ['pending_cce', 'approved', 'rejected', 'paid'];
const INCENTIVE_TYPES = ['ccr', 'recovery', 'performance', 'other'];

type Tab = 'incentives' | 'runner_claims' | 'breakdown_claims';

// react-doctor-disable-next-line react-doctor/no-giant-component -- tab-host page; each tab is already a separate component; parent owns tab routing + shared filters
// react-doctor-disable-next-line react-doctor/prefer-useReducer -- mixed tab/data/filter/UI concerns; each tab's state is independent
export default function IncentivesPage() {
  // TODO: refactor to useReducer (8 useState — mixed tab/data/filter/UI concerns)
  const [activeTab, setActiveTab] = useState<Tab>('incentives');
  const [incentives, setIncentives] = useState<Incentive[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [pagination, setPagination] = useState({ page: 1, total: 0, pages: 0 });
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<{ id: number; status: string } | null>(null);

  const fetchIncentives = useCallback((showLoading = true, signal?: AbortSignal) => {
    if (showLoading) setLoading(true);
    const params = new URLSearchParams();
    if (statusFilter) params.set('status', statusFilter);
    params.set('page', String(pagination.page));
    fetch(`/api/incentives?${params}`, signal ? { signal } : undefined)
      .then(r => r.json())
      .then(data => {
        setIncentives(data.incentives || []);
        if (data.pagination) setPagination(data.pagination);
        setLoading(false);
      })
      .catch(err => { if (err.name !== 'AbortError') setLoading(false); });
  }, [pagination.page, statusFilter]);

  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => {
      fetchIncentives(true, controller.signal);
    });
    return () => controller.abort();
  }, [fetchIncentives]);

  useEffect(() => {
    let currentController: AbortController | null = null;
    const interval = setInterval(() => {
      currentController?.abort();
      currentController = new AbortController();
      fetchIncentives(false, currentController.signal);
    }, 15000);
    return () => { clearInterval(interval); currentController?.abort(); };
  }, [fetchIncentives]);

  const requestStatusUpdate = (id: number, newStatus: string) => {
    setActionError(null);
    setConfirmAction({ id, status: newStatus });
  };

  const executeStatusUpdate = async () => {
    if (!confirmAction) return;
    const { id, status: newStatus } = confirmAction;
    setConfirmAction(null);
    try {
      const res = await fetch(`/api/incentives/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus }),
      });
      if (res.ok) fetchIncentives();
      else setActionError('Failed to update incentive');
    } catch { setActionError('Error updating incentive'); }
  };

  const stats = {
    pendingCce: incentives.filter(i => i.status === 'pending_cce').length,
    approved: incentives.filter(i => i.status === 'approved').length,
    paidThisMonth: incentives
      .filter(i => i.status === 'paid')
      .reduce((sum, i) => sum + (i.amount || 0), 0),
  };

  const formatType = (t: string) => {
    const map: Record<string, string> = { ccr: 'CCR', recovery: 'Recovery', performance: 'Performance', other: 'Other' };
    return map[t] || t;
  };

  const formatStatus = (s: string) => s.replace(/_/g, ' ').toUpperCase();

  const renderActions = (inc: Incentive) => {
    if (inc.status === 'pending_cce') {
      return (
        <div className="flex gap-1.5">
          <Button
            variant="ghost"
            size="compact"
            onClick={() => requestStatusUpdate(inc.id, 'approved')}
            className="bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
          >
            Approve
          </Button>
          <Button
            variant="ghost"
            size="compact"
            onClick={() => requestStatusUpdate(inc.id, 'rejected')}
            className="bg-red-50 text-red-700 hover:bg-red-100"
          >
            Reject
          </Button>
        </div>
      );
    }
    if (inc.status === 'approved') {
      return (
        <Button
          variant="ghost"
          size="compact"
          onClick={() => requestStatusUpdate(inc.id, 'paid')}
          className="bg-blue-50 text-blue-700 hover:bg-blue-100"
        >
          Mark Paid
        </Button>
      );
    }
    return null;
  };

  const columns: ResponsiveColumn<Incentive>[] = [
    {
      key: 'user',
      header: 'User',
      cell: (inc) => <span className="font-medium text-neutral-700">{inc.user_name}</span>,
    },
    {
      key: 'type',
      header: 'Type',
      cell: (inc) => <span className="text-neutral-600">{formatType(inc.incentive_type)}</span>,
      hideOnMd: true,
    },
    {
      key: 'wo',
      header: 'WO#',
      cell: (inc) => (
        <span className="font-mono text-xs text-neutral-600">{inc.wo_num || '-'}</span>
      ),
      hideOnMd: true,
    },
    {
      key: 'amount',
      header: 'Amount',
      cell: (inc) => (
        <span className="font-semibold text-neutral-700">{formatCurrency(inc.amount)}</span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (inc) => <StatusBadge status={formatStatus(inc.status)} />,
    },
    {
      key: 'period',
      header: 'Period',
      cell: (inc) => (
        <span className="font-mono text-xs text-neutral-600">{inc.period_month || '-'}</span>
      ),
      hideOnMd: true,
    },
    {
      key: 'actions',
      header: 'Actions',
      cell: renderActions,
    },
  ];

  const mobileCard = (inc: Incentive) => (
    <div>
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-bold text-neutral-900 text-sm">{inc.user_name}</p>
          <p className="text-xs font-medium text-neutral-500 mt-0.5">
            {formatType(inc.incentive_type)}
            {inc.wo_num ? ` | WO: ${inc.wo_num}` : ''}
          </p>
        </div>
        <StatusBadge status={formatStatus(inc.status)} />
      </div>
      <div className="mt-2 flex items-center justify-between">
        <span className="text-sm font-bold text-neutral-900">{formatCurrency(inc.amount)}</span>
        <span className="text-xs text-neutral-400">{inc.period_month || '-'}</span>
      </div>
      {inc.status === 'pending_cce' && (
        <div className="mt-3 flex gap-2 border-t border-neutral-100 pt-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => requestStatusUpdate(inc.id, 'approved')}
            className="flex-1 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
          >
            Approve
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => requestStatusUpdate(inc.id, 'rejected')}
            className="flex-1 bg-red-50 text-red-700 hover:bg-red-100"
          >
            Reject
          </Button>
        </div>
      )}
      {inc.status === 'approved' && (
        <div className="mt-3 border-t border-neutral-100 pt-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => requestStatusUpdate(inc.id, 'paid')}
            className="w-full bg-blue-50 text-blue-700 hover:bg-blue-100"
          >
            Mark Paid
          </Button>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-5 animate-fade-in page-container-fluid">
      <PageHeader
        eyebrow="Finance"
        title="Incentives"
        description={
          activeTab === 'incentives'
            ? `${pagination.total} record${pagination.total !== 1 ? 's' : ''}`
            : activeTab === 'runner_claims'
              ? 'Runner claim approvals'
              : 'Breakdown claim approvals'
        }
        actions={
          activeTab === 'incentives' ? (
            <Button onClick={() => setShowCreate(true)} className="hidden md:inline-flex">
              New Incentive
            </Button>
          ) : null
        }
      />

      <div className="flex gap-1 border-b border-neutral-200">
        <TabButton active={activeTab === 'incentives'} onClick={() => setActiveTab('incentives')}>
          Incentives
        </TabButton>
        <TabButton active={activeTab === 'runner_claims'} onClick={() => setActiveTab('runner_claims')}>
          Runner Claims
        </TabButton>
        <TabButton active={activeTab === 'breakdown_claims'} onClick={() => setActiveTab('breakdown_claims')}>
          Breakdown Claims
        </TabButton>
      </div>

      {activeTab === 'runner_claims' ? (
        <RunnerClaimsTab />
      ) : activeTab === 'breakdown_claims' ? (
        <BreakdownClaimsTab />
      ) : (
      <>
      <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
        <StatCard title="Pending CCE" value={stats.pendingCce} icon="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" color="yellow" />
        <StatCard title="Approved" value={stats.approved} icon="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" color="green" />
        <StatCard title="Total Paid (Month)" value={formatCurrency(stats.paidThisMonth)} icon="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" color="orange" />
      </div>

      {actionError && (
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-red-50 border border-red-200 rounded-xl text-sm font-medium text-red-700">
          <span>{actionError}</span>
          <Button variant="ghost" size="compact" onClick={() => setActionError(null)} className="shrink-0 text-red-400 hover:text-red-600">
            <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
          </Button>
        </div>
      )}

      <ConfirmDialog
        open={!!confirmAction}
        onClose={() => setConfirmAction(null)}
        onConfirm={executeStatusUpdate}
        title="Update Incentive Status"
        description={confirmAction ? `Mark this incentive as "${confirmAction.status}"?` : ''}
        confirmLabel="Yes, update"
        variant="warning"
      />

      <div className="flex overflow-x-auto gap-2 pb-1 scrollbar-none">
        <Select
          value={statusFilter}
          onChange={e => setStatusFilter(e.target.value)}
          options={[
            { label: 'All Statuses', value: '' },
            ...STATUSES.map(s => ({ label: formatStatus(s), value: s })),
          ]}
          className="shrink-0 w-48"
        />
      </div>

      <ResponsiveTable<Incentive>
        data={incentives}
        columns={columns}
        rowKey={(inc) => String(inc.id)}
        mobileCard={mobileCard}
        loading={loading}
        emptyTitle="No incentives found"
        variant="list"
      />

      <FAB label="New Incentive" onClick={() => setShowCreate(true)} />

      <Modal open={showCreate} onClose={() => setShowCreate(false)} title="New Incentive" size="lg">
        <CreateIncentiveForm onClose={() => setShowCreate(false)} onCreated={() => { setShowCreate(false); fetchIncentives(); }} />
      </Modal>
      </>
      )}
    </div>
  );
}

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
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

function CreateIncentiveForm({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [form, setForm] = useState({
    user_name: '', user_id: '', incentive_type: 'ccr', wo_num: '', amount: '', period_month: '', description: '', notes: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/incentives', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          user_id: form.user_id ? parseInt(form.user_id) : null,
          amount: parseFloat(form.amount),
        }),
      });
      if (res.ok) onCreated();
      else setFormError('Failed to create incentive');
    } catch { setFormError('Error creating incentive'); }
    setSubmitting(false);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Input label="User Name" required value={form.user_name} onChange={e => setForm(prev => ({ ...prev, user_name: e.target.value }))} />
        <Input label="User ID" type="number" value={form.user_id} onChange={e => setForm(prev => ({ ...prev, user_id: e.target.value }))} />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Select
          label="Type"
          value={form.incentive_type}
          onChange={e => setForm(prev => ({ ...prev, incentive_type: e.target.value }))}
          options={INCENTIVE_TYPES.map(t => ({ label: t === 'ccr' ? 'CCR' : t.charAt(0).toUpperCase() + t.slice(1), value: t }))}
        />
        <Input label="Amount (SGD)" type="number" step="0.01" required value={form.amount} onChange={e => setForm(prev => ({ ...prev, amount: e.target.value }))} />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Input label="Work Order #" value={form.wo_num} onChange={e => setForm(prev => ({ ...prev, wo_num: e.target.value }))} />
        <Input label="Period (YYYY-MM)" type="month" value={form.period_month} onChange={e => setForm(prev => ({ ...prev, period_month: e.target.value }))} />
      </div>
      <Input label="Description" value={form.description} onChange={e => setForm(prev => ({ ...prev, description: e.target.value }))} />
      <Field label="Notes">
        <textarea value={form.notes} onChange={e => setForm(prev => ({ ...prev, notes: e.target.value }))} rows={2}
          className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-sm text-neutral-900 min-h-[44px] placeholder:text-neutral-400 transition-all duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal resize-none" />
      </Field>
      {formError && (
        <p className="text-xs font-medium text-red-600">{formError}</p>
      )}

      <div className="flex gap-3 justify-end pt-3 border-t border-neutral-100">
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="submit" loading={submitting}>
          {submitting ? 'Creating...' : 'Create Incentive'}
        </Button>
      </div>
    </form>
  );
}
