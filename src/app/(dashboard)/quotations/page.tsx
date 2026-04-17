'use client';

import { useState, useEffect, useCallback } from 'react';
import StatCard from '@/components/ui/StatCard';
import StatusBadge from '@/components/ui/StatusBadge';
import Modal from '@/components/ui/modal';
import FAB from '@/components/ui/fab';
import { SkeletonTable } from '@/components/ui/Skeleton';
import { formatCurrency, formatDate } from '@/lib/utils';

interface QuotationItem {
  id?: number;
  item_type: string;
  description: string;
  quantity: number;
  unit_price: number;
  total_price?: number;
  sort_order?: number;
}

interface Quotation {
  id: number;
  quotation_ref: string;
  wo_num: string | null;
  customer_code: string | null;
  customer_name: string | null;
  vehicle_regno: string | null;
  subtotal: number;
  tax_amount: number;
  total_amount: number;
  status: string;
  valid_until: string | null;
  notes: string | null;
  item_count: number;
  created_at: string;
  created_by: string | null;
}

const STATUSES = ['draft', 'sent', 'approved', 'rejected', 'expired'];

export default function QuotationsPage() {
  const [quotations, setQuotations] = useState<Quotation[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [pagination, setPagination] = useState({ page: 1, total: 0, pages: 0 });
  const [actionError, setActionError] = useState<string | null>(null);

  const fetchQuotations = useCallback((showLoading = true, signal?: AbortSignal) => {
    if (showLoading) setLoading(true);
    const params = new URLSearchParams();
    if (statusFilter) params.set('status', statusFilter);
    params.set('page', String(pagination.page));
    fetch(`/api/quotations?${params}`, signal ? { signal } : undefined)
      .then(r => r.json())
      .then(data => {
        setQuotations(data.quotations || []);
        if (data.pagination) setPagination(data.pagination);
        setLoading(false);
      })
      .catch(err => { if (err.name !== 'AbortError') setLoading(false); });
  }, [pagination.page, statusFilter]);

  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => {
      fetchQuotations(true, controller.signal);
    });
    return () => controller.abort();
  }, [fetchQuotations]);

  useEffect(() => {
    let currentController: AbortController | null = null;
    const interval = setInterval(() => {
      currentController?.abort();
      currentController = new AbortController();
      fetchQuotations(false, currentController.signal);
    }, 15000);
    return () => { clearInterval(interval); currentController?.abort(); };
  }, [fetchQuotations]);

  const handleApproveReject = async (id: number, action: 'approve' | 'reject') => {
    setActionError(null);
    const reason = action === 'reject' ? window.prompt('Rejection reason:') : null;
    if (action === 'reject' && reason === null) return;
    try {
      const res = await fetch(`/api/quotations/${id}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, reason }),
      });
      if (res.ok) fetchQuotations();
      else setActionError(`Failed to ${action} quotation`);
    } catch { setActionError(`Error ${action}ing quotation`); }
  };

  const stats = {
    total: pagination.total,
    pending: quotations.filter(q => ['draft', 'sent'].includes(q.status)).length,
    approved: quotations.filter(q => q.status === 'approved').length,
    totalValue: quotations.reduce((sum, q) => sum + (q.total_amount || 0), 0),
  };

  return (
    <div className="space-y-5 animate-fade-in page-standard">
      <div className="flex items-center justify-between">
        <div>
          <p className="label-eyebrow">Finance</p>
          <h1 className="text-xl font-bold text-charcoal mt-1">Quotations</h1>
          <p className="text-[15px] font-medium text-neutral-400 mt-0.5">{pagination.total} quotation{pagination.total !== 1 ? 's' : ''}</p>
        </div>
        <button onClick={() => setShowCreate(true)} className="hidden md:inline-flex px-4 py-2 text-[13px] bg-charcoal text-white rounded-lg hover:bg-charcoal-light transition-colors font-medium">
          New Quotation
        </button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard title="Total" value={stats.total} icon="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" color="blue" />
        <StatCard title="Pending Approval" value={stats.pending} icon="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" color="yellow" />
        <StatCard title="Approved" value={stats.approved} icon="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" color="green" />
        <StatCard title="Total Value" value={formatCurrency(stats.totalValue)} icon="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" color="orange" />
      </div>

      {actionError && (
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-red-50 border border-red-200 rounded-xl text-[14px] font-medium text-red-700">
          <span>{actionError}</span>
          <button onClick={() => setActionError(null)} className="shrink-0 text-red-400 hover:text-red-600 transition-colors">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>
      )}

      <div className="flex overflow-x-auto gap-2 pb-1 scrollbar-none">
        <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}
          className="shrink-0 px-4 py-2 text-[15px] font-medium bg-white border border-neutral-200/80 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 transition-all appearance-none cursor-pointer">
          <option value="">All Statuses</option>
          {STATUSES.map(s => <option key={s} value={s}>{s.charAt(0).toUpperCase() + s.slice(1)}</option>)}
        </select>
      </div>

      {loading ? <SkeletonTable rows={8} cols={9} /> : (
        <>
          {/* Desktop table */}
          <div className="hidden md:block bg-white rounded-2xl border border-neutral-200/80 overflow-visible shadow-sm shadow-neutral-900/[0.03]">
            <table className="w-full text-[15px]">
              <thead>
                <tr className="border-b border-neutral-100 bg-neutral-50/80">
                  <th className="px-4 py-3 text-left text-[13px] font-bold text-neutral-400 uppercase tracking-wider">Ref</th>
                  <th className="px-4 py-3 text-left text-[13px] font-bold text-neutral-400 uppercase tracking-wider">Customer</th>
                  <th className="px-4 py-3 text-left text-[13px] font-bold text-neutral-400 uppercase tracking-wider">Vehicle</th>
                  <th className="px-4 py-3 text-left text-[13px] font-bold text-neutral-400 uppercase tracking-wider">WO#</th>
                  <th className="px-4 py-3 text-left text-[13px] font-bold text-neutral-400 uppercase tracking-wider">Items</th>
                  <th className="px-4 py-3 text-left text-[13px] font-bold text-neutral-400 uppercase tracking-wider">Total</th>
                  <th className="px-4 py-3 text-left text-[13px] font-bold text-neutral-400 uppercase tracking-wider">Status</th>
                  <th className="px-4 py-3 text-left text-[13px] font-bold text-neutral-400 uppercase tracking-wider">Created</th>
                  <th className="px-4 py-3 text-left text-[13px] font-bold text-neutral-400 uppercase tracking-wider">Actions</th>
                </tr>
              </thead>
              <tbody>
                {quotations.map(q => (
                  <tr key={q.id} className="border-b border-neutral-50 hover:bg-neutral-50/60 transition-colors">
                    <td className="px-4 py-3 font-bold text-primary">{q.quotation_ref}</td>
                    <td className="px-4 py-3 text-neutral-700 font-medium">{q.customer_name || '-'}</td>
                    <td className="px-4 py-3 text-neutral-600">{q.vehicle_regno || '-'}</td>
                    <td className="px-4 py-3 text-neutral-600 font-mono text-[13px]">{q.wo_num || '-'}</td>
                    <td className="px-4 py-3 text-neutral-600 text-center">{q.item_count}</td>
                    <td className="px-4 py-3 text-neutral-700 font-semibold">{formatCurrency(q.total_amount)}</td>
                    <td className="px-4 py-3"><StatusBadge status={q.status.toUpperCase()} /></td>
                    <td className="px-4 py-3 text-neutral-600 font-mono text-[13px]">{formatDate(q.created_at)}</td>
                    <td className="px-4 py-3">
                      <div className="flex gap-1.5">
                        {['draft', 'sent'].includes(q.status) && (
                          <>
                            <button onClick={() => handleApproveReject(q.id, 'approve')}
                              className="px-2.5 py-1 text-[12px] font-bold rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-colors">
                              Approve
                            </button>
                            <button onClick={() => handleApproveReject(q.id, 'reject')}
                              className="px-2.5 py-1 text-[12px] font-bold rounded-lg bg-red-50 text-red-700 hover:bg-red-100 transition-colors">
                              Reject
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {quotations.length === 0 && (
                  <tr><td colSpan={9} className="px-4 py-12 text-center text-neutral-400 text-[15px] font-medium">
                    <div className="flex flex-col items-center gap-2">
                      <svg className="w-8 h-8 text-neutral-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                      </svg>
                      No quotations found.
                    </div>
                  </td></tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile: card list */}
          <div className="md:hidden space-y-3">
            {quotations.length === 0 ? (
              <div className="bg-white rounded-2xl border border-neutral-200 px-4 py-12 text-center text-[15px] font-medium text-neutral-400">
                No quotations found.
              </div>
            ) : (
              quotations.map(q => (
                <div key={q.id} className="bg-white rounded-2xl border border-neutral-200/80 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-bold text-primary text-[15px]">{q.quotation_ref}</p>
                      <p className="text-[13px] font-medium text-neutral-600 mt-0.5">{q.customer_name || 'No customer'}</p>
                    </div>
                    <StatusBadge status={q.status.toUpperCase()} />
                  </div>
                  <div className="mt-2 flex items-center gap-3 text-[13px] font-medium text-neutral-500">
                    <span>{q.vehicle_regno || '-'}</span>
                    {q.wo_num && <><span className="text-neutral-300">|</span><span>WO: {q.wo_num}</span></>}
                  </div>
                  <div className="mt-2 flex items-center justify-between">
                    <span className="text-[15px] font-bold text-neutral-900">{formatCurrency(q.total_amount)}</span>
                    <span className="text-[12px] text-neutral-400">{q.item_count} item{q.item_count !== 1 ? 's' : ''}</span>
                  </div>
                  {['draft', 'sent'].includes(q.status) && (
                    <div className="mt-3 flex gap-2 border-t border-neutral-100 pt-3">
                      <button onClick={() => handleApproveReject(q.id, 'approve')}
                        className="flex-1 py-2 text-[13px] font-bold rounded-xl bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-colors">
                        Approve
                      </button>
                      <button onClick={() => handleApproveReject(q.id, 'reject')}
                        className="flex-1 py-2 text-[13px] font-bold rounded-xl bg-red-50 text-red-700 hover:bg-red-100 transition-colors">
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </>
      )}

      <FAB label="New Quotation" onClick={() => setShowCreate(true)} />

      <Modal open={showCreate} onClose={() => setShowCreate(false)} title="New Quotation" size="xl">
        <CreateQuotationForm onClose={() => setShowCreate(false)} onCreated={() => { setShowCreate(false); fetchQuotations(); }} />
      </Modal>
    </div>
  );
}

function CreateQuotationForm({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [form, setForm] = useState({
    customer_name: '', customer_code: '', vehicle_regno: '', wo_num: '', notes: '', valid_until: '',
  });
  const [items, setItems] = useState<QuotationItem[]>([
    { item_type: 'labor', description: '', quantity: 1, unit_price: 0 },
  ]);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const addItem = () => {
    setItems([...items, { item_type: 'labor', description: '', quantity: 1, unit_price: 0 }]);
  };

  const removeItem = (index: number) => {
    if (items.length <= 1) return;
    setItems(items.filter((_, i) => i !== index));
  };

  const updateItem = (index: number, field: keyof QuotationItem, value: string | number) => {
    setItems(items.map((item, i) => i === index ? { ...item, [field]: value } : item));
  };

  const subtotal = items.reduce((sum, item) => sum + item.quantity * item.unit_price, 0);
  const tax = Math.round(subtotal * 0.09 * 100) / 100;
  const total = Math.round((subtotal + tax) * 100) / 100;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/quotations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, items }),
      });
      if (res.ok) onCreated();
      else setFormError('Failed to create quotation');
    } catch { setFormError('Error creating quotation'); }
    setSubmitting(false);
  };

  const inputClass = 'w-full mt-1.5 px-3.5 py-2.5 text-[15px] font-medium border border-neutral-200/80 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary/40 focus:outline-none transition-all bg-neutral-50/50 focus:bg-white';
  const labelClass = 'text-[13px] font-bold text-neutral-500 uppercase tracking-wider';

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className={labelClass}>Customer Name</label>
          <input required value={form.customer_name} onChange={e => setForm({ ...form, customer_name: e.target.value })} className={inputClass} />
        </div>
        <div>
          <label className={labelClass}>Customer Code</label>
          <input value={form.customer_code} onChange={e => setForm({ ...form, customer_code: e.target.value })} className={inputClass} />
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className={labelClass}>Vehicle Reg No</label>
          <input value={form.vehicle_regno} onChange={e => setForm({ ...form, vehicle_regno: e.target.value })} className={inputClass} />
        </div>
        <div>
          <label className={labelClass}>Work Order #</label>
          <input value={form.wo_num} onChange={e => setForm({ ...form, wo_num: e.target.value })} className={inputClass} />
        </div>
      </div>
      <div>
        <label className={labelClass}>Valid Until</label>
        <input type="date" value={form.valid_until} onChange={e => setForm({ ...form, valid_until: e.target.value })} className={inputClass} />
      </div>

      {/* Line Items */}
      <div className="border-t border-neutral-100 pt-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-[14px] font-bold text-neutral-700">Line Items</h3>
          <button type="button" onClick={addItem}
            className="px-3 py-1.5 text-[13px] font-bold text-primary hover:text-primary-dark hover:bg-primary/5 rounded-lg transition-colors">
            + Add Item
          </button>
        </div>
        <div className="space-y-3">
          {items.map((item, i) => (
            <div key={i} className="grid grid-cols-12 gap-2 items-end bg-neutral-50/80 rounded-xl p-3">
              <div className="col-span-12 sm:col-span-2">
                <label className="text-[11px] font-bold text-neutral-400 uppercase">Type</label>
                <select value={item.item_type} onChange={e => updateItem(i, 'item_type', e.target.value)}
                  className="w-full mt-1 px-2.5 py-2 text-[14px] font-medium border border-neutral-200/80 rounded-lg focus:ring-2 focus:ring-primary/20 focus:border-primary/40 focus:outline-none bg-white">
                  <option value="labor">Labor</option>
                  <option value="material">Material</option>
                  <option value="service">Service</option>
                  <option value="other">Other</option>
                </select>
              </div>
              <div className="col-span-12 sm:col-span-4">
                <label className="text-[11px] font-bold text-neutral-400 uppercase">Description</label>
                <input required value={item.description} onChange={e => updateItem(i, 'description', e.target.value)}
                  className="w-full mt-1 px-2.5 py-2 text-[14px] font-medium border border-neutral-200/80 rounded-lg focus:ring-2 focus:ring-primary/20 focus:border-primary/40 focus:outline-none bg-white" />
              </div>
              <div className="col-span-4 sm:col-span-2">
                <label className="text-[11px] font-bold text-neutral-400 uppercase">Qty</label>
                <input type="number" min="0.01" step="0.01" required value={item.quantity} onChange={e => updateItem(i, 'quantity', parseFloat(e.target.value) || 0)}
                  className="w-full mt-1 px-2.5 py-2 text-[14px] font-medium border border-neutral-200/80 rounded-lg focus:ring-2 focus:ring-primary/20 focus:border-primary/40 focus:outline-none bg-white" />
              </div>
              <div className="col-span-5 sm:col-span-2">
                <label className="text-[11px] font-bold text-neutral-400 uppercase">Unit Price</label>
                <input type="number" min="0" step="0.01" required value={item.unit_price} onChange={e => updateItem(i, 'unit_price', parseFloat(e.target.value) || 0)}
                  className="w-full mt-1 px-2.5 py-2 text-[14px] font-medium border border-neutral-200/80 rounded-lg focus:ring-2 focus:ring-primary/20 focus:border-primary/40 focus:outline-none bg-white" />
              </div>
              <div className="col-span-2 sm:col-span-1 text-right">
                <p className="text-[11px] font-bold text-neutral-400 uppercase">Total</p>
                <p className="mt-1 py-2 text-[14px] font-bold text-neutral-700">{formatCurrency(item.quantity * item.unit_price)}</p>
              </div>
              <div className="col-span-1 flex items-end justify-center">
                <button type="button" onClick={() => removeItem(i)} disabled={items.length <= 1}
                  className="p-2 rounded-lg text-neutral-400 hover:text-red-600 hover:bg-red-50 transition-colors disabled:opacity-30 disabled:cursor-not-allowed">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                  </svg>
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Totals */}
        <div className="mt-4 flex flex-col items-end gap-1 text-[14px]">
          <div className="flex gap-8"><span className="text-neutral-500 font-medium">Subtotal:</span><span className="font-bold text-neutral-700 w-28 text-right">{formatCurrency(subtotal)}</span></div>
          <div className="flex gap-8"><span className="text-neutral-500 font-medium">Tax (9%):</span><span className="font-bold text-neutral-700 w-28 text-right">{formatCurrency(tax)}</span></div>
          <div className="flex gap-8 border-t border-neutral-200 pt-1 mt-1"><span className="text-neutral-900 font-bold">Total:</span><span className="font-bold text-neutral-900 w-28 text-right">{formatCurrency(total)}</span></div>
        </div>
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
          {submitting ? 'Creating...' : 'Create Quotation'}
        </button>
      </div>
    </form>
  );
}
