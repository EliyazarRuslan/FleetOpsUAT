'use client';

import { useState, useEffect, useCallback } from 'react';
import StatCard from '@/components/ui/StatCard';
import StatusBadge from '@/components/ui/StatusBadge';
import Modal from '@/components/ui/modal';
import FAB from '@/components/ui/fab';
import { SkeletonTable } from '@/components/ui/Skeleton';
import { formatCurrency } from '@/lib/utils';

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

export default function IncentivesPage() {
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

  return (
    <div className="space-y-5 animate-fade-in page-standard">
      <div className="flex items-center justify-between">
        <div>
          <p className="label-eyebrow">Finance</p>
          <h1 className="text-xl font-bold text-charcoal mt-1">Incentives</h1>
          <p className="text-[15px] font-medium text-neutral-400 mt-0.5">{pagination.total} record{pagination.total !== 1 ? 's' : ''}</p>
        </div>
        <button onClick={() => setShowCreate(true)} className="hidden md:inline-flex px-4 py-2 text-[13px] bg-charcoal text-white rounded-lg hover:bg-charcoal-light transition-colors font-medium">
          New Incentive
        </button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
        <StatCard title="Pending CCE" value={stats.pendingCce} icon="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" color="yellow" />
        <StatCard title="Approved" value={stats.approved} icon="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" color="green" />
        <StatCard title="Total Paid (Month)" value={formatCurrency(stats.paidThisMonth)} icon="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" color="orange" />
      </div>

      {actionError && (
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-red-50 border border-red-200 rounded-xl text-[14px] font-medium text-red-700">
          <span>{actionError}</span>
          <button onClick={() => setActionError(null)} className="shrink-0 text-red-400 hover:text-red-600 transition-colors">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>
      )}

      {confirmAction && (
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-amber-50 border border-amber-200 rounded-xl text-[14px] font-medium text-amber-800">
          <span>Mark this incentive as &quot;{confirmAction.status}&quot;?</span>
          <div className="flex gap-2 shrink-0">
            <button onClick={() => setConfirmAction(null)}
              className="px-3 py-1 text-[13px] font-bold rounded-lg bg-white border border-amber-200 text-amber-700 hover:bg-amber-100 transition-colors">
              No
            </button>
            <button onClick={executeStatusUpdate}
              className="px-3 py-1 text-[13px] font-bold rounded-lg bg-amber-600 text-white hover:bg-amber-700 transition-colors">
              Yes
            </button>
          </div>
        </div>
      )}

      <div className="flex overflow-x-auto gap-2 pb-1 scrollbar-none">
        <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}
          className="shrink-0 px-4 py-2 text-[15px] font-medium bg-white border border-neutral-200/80 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 transition-all appearance-none cursor-pointer">
          <option value="">All Statuses</option>
          {STATUSES.map(s => <option key={s} value={s}>{formatStatus(s)}</option>)}
        </select>
      </div>

      {loading ? <SkeletonTable rows={8} cols={7} /> : (
        <>
          {/* Desktop table */}
          <div className="hidden md:block bg-white rounded-2xl border border-neutral-200/80 overflow-visible shadow-sm shadow-neutral-900/[0.03]">
            <table className="w-full text-[15px]">
              <thead>
                <tr className="border-b border-neutral-100 bg-neutral-50/80">
                  <th className="px-4 py-3 text-left text-[13px] font-bold text-neutral-400 uppercase tracking-wider">User</th>
                  <th className="px-4 py-3 text-left text-[13px] font-bold text-neutral-400 uppercase tracking-wider">Type</th>
                  <th className="px-4 py-3 text-left text-[13px] font-bold text-neutral-400 uppercase tracking-wider">WO#</th>
                  <th className="px-4 py-3 text-left text-[13px] font-bold text-neutral-400 uppercase tracking-wider">Amount</th>
                  <th className="px-4 py-3 text-left text-[13px] font-bold text-neutral-400 uppercase tracking-wider">Status</th>
                  <th className="px-4 py-3 text-left text-[13px] font-bold text-neutral-400 uppercase tracking-wider">Period</th>
                  <th className="px-4 py-3 text-left text-[13px] font-bold text-neutral-400 uppercase tracking-wider">Actions</th>
                </tr>
              </thead>
              <tbody>
                {incentives.map(inc => (
                  <tr key={inc.id} className="border-b border-neutral-50 hover:bg-neutral-50/60 transition-colors">
                    <td className="px-4 py-3 text-neutral-700 font-medium">{inc.user_name}</td>
                    <td className="px-4 py-3 text-neutral-600">{formatType(inc.incentive_type)}</td>
                    <td className="px-4 py-3 text-neutral-600 font-mono text-[13px]">{inc.wo_num || '-'}</td>
                    <td className="px-4 py-3 text-neutral-700 font-semibold">{formatCurrency(inc.amount)}</td>
                    <td className="px-4 py-3"><StatusBadge status={formatStatus(inc.status)} /></td>
                    <td className="px-4 py-3 text-neutral-600 font-mono text-[13px]">{inc.period_month || '-'}</td>
                    <td className="px-4 py-3">
                      <div className="flex gap-1.5">
                        {inc.status === 'pending_cce' && (
                          <>
                            <button onClick={() => requestStatusUpdate(inc.id, 'approved')}
                              className="px-2.5 py-1 text-[12px] font-bold rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-colors">
                              Approve
                            </button>
                            <button onClick={() => requestStatusUpdate(inc.id, 'rejected')}
                              className="px-2.5 py-1 text-[12px] font-bold rounded-lg bg-red-50 text-red-700 hover:bg-red-100 transition-colors">
                              Reject
                            </button>
                          </>
                        )}
                        {inc.status === 'approved' && (
                          <button onClick={() => requestStatusUpdate(inc.id, 'paid')}
                            className="px-2.5 py-1 text-[12px] font-bold rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 transition-colors">
                            Mark Paid
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {incentives.length === 0 && (
                  <tr><td colSpan={7} className="px-4 py-12 text-center text-neutral-400 text-[15px] font-medium">
                    <div className="flex flex-col items-center gap-2">
                      <svg className="w-8 h-8 text-neutral-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                      </svg>
                      No incentives found.
                    </div>
                  </td></tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile: card list */}
          <div className="md:hidden space-y-3">
            {incentives.length === 0 ? (
              <div className="bg-white rounded-2xl border border-neutral-200 px-4 py-12 text-center text-[15px] font-medium text-neutral-400">
                No incentives found.
              </div>
            ) : (
              incentives.map(inc => (
                <div key={inc.id} className="bg-white rounded-2xl border border-neutral-200/80 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-bold text-neutral-900 text-[15px]">{inc.user_name}</p>
                      <p className="text-[13px] font-medium text-neutral-500 mt-0.5">{formatType(inc.incentive_type)}{inc.wo_num ? ` | WO: ${inc.wo_num}` : ''}</p>
                    </div>
                    <StatusBadge status={formatStatus(inc.status)} />
                  </div>
                  <div className="mt-2 flex items-center justify-between">
                    <span className="text-[15px] font-bold text-neutral-900">{formatCurrency(inc.amount)}</span>
                    <span className="text-[12px] text-neutral-400">{inc.period_month || '-'}</span>
                  </div>
                  {inc.status === 'pending_cce' && (
                    <div className="mt-3 flex gap-2 border-t border-neutral-100 pt-3">
                      <button onClick={() => requestStatusUpdate(inc.id, 'approved')}
                        className="flex-1 py-2 text-[13px] font-bold rounded-xl bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-colors">
                        Approve
                      </button>
                      <button onClick={() => requestStatusUpdate(inc.id, 'rejected')}
                        className="flex-1 py-2 text-[13px] font-bold rounded-xl bg-red-50 text-red-700 hover:bg-red-100 transition-colors">
                        Reject
                      </button>
                    </div>
                  )}
                  {inc.status === 'approved' && (
                    <div className="mt-3 border-t border-neutral-100 pt-3">
                      <button onClick={() => requestStatusUpdate(inc.id, 'paid')}
                        className="w-full py-2 text-[13px] font-bold rounded-xl bg-blue-50 text-blue-700 hover:bg-blue-100 transition-colors">
                        Mark Paid
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </>
      )}

      <FAB label="New Incentive" onClick={() => setShowCreate(true)} />

      <Modal open={showCreate} onClose={() => setShowCreate(false)} title="New Incentive" size="lg">
        <CreateIncentiveForm onClose={() => setShowCreate(false)} onCreated={() => { setShowCreate(false); fetchIncentives(); }} />
      </Modal>
    </div>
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

  const inputClass = 'w-full mt-1.5 px-3.5 py-2.5 text-[15px] font-medium border border-neutral-200/80 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary/40 focus:outline-none transition-all bg-neutral-50/50 focus:bg-white';
  const labelClass = 'text-[13px] font-bold text-neutral-500 uppercase tracking-wider';

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className={labelClass}>User Name</label>
          <input required value={form.user_name} onChange={e => setForm({ ...form, user_name: e.target.value })} className={inputClass} />
        </div>
        <div>
          <label className={labelClass}>User ID</label>
          <input type="number" value={form.user_id} onChange={e => setForm({ ...form, user_id: e.target.value })} className={inputClass} />
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className={labelClass}>Type</label>
          <select value={form.incentive_type} onChange={e => setForm({ ...form, incentive_type: e.target.value })}
            className={inputClass}>
            {INCENTIVE_TYPES.map(t => <option key={t} value={t}>{t === 'ccr' ? 'CCR' : t.charAt(0).toUpperCase() + t.slice(1)}</option>)}
          </select>
        </div>
        <div>
          <label className={labelClass}>Amount (SGD)</label>
          <input type="number" step="0.01" required value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} className={inputClass} />
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className={labelClass}>Work Order #</label>
          <input value={form.wo_num} onChange={e => setForm({ ...form, wo_num: e.target.value })} className={inputClass} />
        </div>
        <div>
          <label className={labelClass}>Period (YYYY-MM)</label>
          <input type="month" value={form.period_month} onChange={e => setForm({ ...form, period_month: e.target.value })} className={inputClass} />
        </div>
      </div>
      <div>
        <label className={labelClass}>Description</label>
        <input value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} className={inputClass} />
      </div>
      <div>
        <label className={labelClass}>Notes</label>
        <textarea value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} rows={2}
          className="w-full mt-1.5 px-3.5 py-2.5 text-[15px] font-medium border border-neutral-200/80 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary/40 focus:outline-none transition-all resize-none bg-neutral-50/50 focus:bg-white" />
      </div>
      {formError && (
        <p className="text-[13px] font-medium text-red-600">{formError}</p>
      )}

      <div className="flex gap-3 justify-end pt-3 border-t border-neutral-100">
        <button type="button" onClick={onClose} className="px-5 py-2.5 text-[15px] border border-neutral-200/80 rounded-xl hover:bg-neutral-50 hover:border-neutral-300 transition-all font-bold text-neutral-600">Cancel</button>
        <button type="submit" disabled={submitting} className="px-4 py-2 text-[13px] bg-charcoal text-white rounded-lg hover:bg-charcoal-light transition-colors font-medium disabled:opacity-50">
          {submitting ? 'Creating...' : 'Create Incentive'}
        </button>
      </div>
    </form>
  );
}
