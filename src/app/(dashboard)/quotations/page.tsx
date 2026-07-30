'use client';

import { useState, useEffect, useCallback } from 'react';
import StatCard from '@/components/ui/StatCard';
import StatusBadge from '@/components/ui/StatusBadge';
import Modal from '@/components/ui/modal';
import FAB from '@/components/ui/fab';
import { SkeletonTable } from '@/components/ui/Skeleton';
import { formatCurrency, formatDate } from '@/lib/utils';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Textarea from '@/components/ui/textarea';
import Select from '@/components/ui/Select';
import Dialog from '@/components/ui/Dialog';
import EmptyState from '@/components/ui/EmptyState';
import { toast } from '@/components/ui/Toast';
import ExportButton from '@/components/ui/ExportButton';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import RequestQuotationModal from './_components/RequestQuotationModal';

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

// react-doctor-disable-next-line react-doctor/no-giant-component -- orchestration page; sub-views (table, filters, modals) already extracted, parent owns shared list state
// react-doctor-disable-next-line react-doctor/prefer-useReducer -- mixed data/filter/UI concerns with independent update paths (load, search, status filter, modals)
// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata defined in layout
export default function QuotationsPage() {
  const { canCreate, canDo } = useModulePermissions('quotations');
  // TODO: refactor to useReducer (10 useState — mixed data/filter/UI concerns)
  const [quotations, setQuotations] = useState<Quotation[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [slowLoad, setSlowLoad] = useState(false);
  const [statusFilter, setStatusFilter] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [showRequest, setShowRequest] = useState(false);
  const [pagination, setPagination] = useState({ page: 1, total: 0, pages: 0 });
  const [actionError, setActionError] = useState<string | null>(null);

  const fetchQuotations = useCallback((showLoading = true, signal?: AbortSignal) => {
    if (showLoading) {
      setLoading(true);
      setLoadError(null);
    }
    const params = new URLSearchParams();
    if (statusFilter) params.set('status', statusFilter);
    params.set('page', String(pagination.page));
    fetch(`/api/quotations?${params}`, signal ? { signal } : undefined)
      .then(async r => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then(data => {
        setQuotations(data.quotations || []);
        if (data.pagination) setPagination(data.pagination);
        setLoadError(null);
        setLoading(false);
      })
      .catch(err => {
        if (err?.name === 'AbortError') return;
        if (showLoading) {
          setLoadError(err instanceof Error ? err.message : 'Failed to load quotations');
          setLoading(false);
        }
        // If this was a background poll, keep current data but surface a subtle action error
      });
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

  useEffect(() => {
    if (!loading) {
      // Reset slow flag when fetch settles; guarded by loading dep.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSlowLoad(false);
      return;
    }
    const t = window.setTimeout(() => setSlowLoad(true), 12_000);
    return () => window.clearTimeout(t);
  }, [loading]);

  const [rejectDialog, setRejectDialog] = useState<{ id: number } | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const handleApprove = async (id: number) => {
    setActionError(null);
    try {
      const res = await fetch(`/api/quotations/${id}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'approve', reason: null }),
      });
      if (res.ok) { toast.success('Quotation approved'); fetchQuotations(); }
      else { toast.error('Failed to approve quotation'); setActionError('Failed to approve quotation'); }
    } catch { toast.error('Error approving quotation'); setActionError('Error approving quotation'); }
  };

  const handleRejectConfirm = async () => {
    if (!rejectDialog) return;
    setActionError(null);
    try {
      const res = await fetch(`/api/quotations/${rejectDialog.id}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reject', reason: rejectReason }),
      });
      if (res.ok) { toast.success('Quotation rejected'); fetchQuotations(); }
      else { toast.error('Failed to reject quotation'); setActionError('Failed to reject quotation'); }
    } catch { toast.error('Error rejecting quotation'); setActionError('Error rejecting quotation'); }
    setRejectDialog(null);
    setRejectReason('');
  };

  const stats = {
    total: pagination.total,
    pending: quotations.filter(q => ['draft', 'sent'].includes(q.status)).length,
    approved: quotations.filter(q => q.status === 'approved').length,
    totalValue: quotations.reduce((sum, q) => sum + (q.total_amount || 0), 0),
  };

  return (
    <div className="space-y-5 animate-fade-in page-container-fluid">
      <PageHeader
        eyebrow="Finance"
        title="Quotations"
        description={`${pagination.total} quotation${pagination.total !== 1 ? 's' : ''}`}
        actions={
          <>
            <ExportButton
              items={[{ type: 'quotations', label: 'Quotations' }]}
              disabled={!canDo('export')}
              title={canDo('export') ? undefined : 'Not permitted for your role'}
            />
            <Button variant="secondary" onClick={() => setShowRequest(true)} className="hidden md:inline-flex">
              Request from Workshop
            </Button>
            {canCreate && (
              <Button onClick={() => setShowCreate(true)} className="hidden md:inline-flex">
                New Quotation
              </Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard title="Total" value={stats.total} icon="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" color="blue" />
        <StatCard title="Pending Approval" value={stats.pending} icon="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" color="yellow" />
        <StatCard title="Approved" value={stats.approved} icon="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" color="green" />
        <StatCard title="Total Value" value={formatCurrency(stats.totalValue)} icon="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" color="orange" />
      </div>

      {actionError && (
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-red-50 border border-red-200 rounded-xl text-sm font-medium text-red-700">
          <span>{actionError}</span>
          <Button variant="ghost" size="compact" onClick={() => setActionError(null)} className="shrink-0 text-red-400 hover:text-red-600">
            <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
          </Button>
        </div>
      )}

      <div className="flex overflow-x-auto gap-2 pb-1 scrollbar-none">
        <Select
          value={statusFilter}
          onChange={e => setStatusFilter(e.target.value)}
          options={[
            { label: 'All Statuses', value: '' },
            ...STATUSES.map(s => ({ label: s.charAt(0).toUpperCase() + s.slice(1), value: s })),
          ]}
          className="shrink-0 w-48"
        />
      </div>

      {loading ? (
        <div className="space-y-3">
          <SkeletonTable rows={8} cols={9} />
          {slowLoad && (
            <div className="flex flex-col items-center gap-2 pt-2 text-center">
              <p className="text-xs text-neutral-500">Still loading…</p>
              <Button variant="outline" size="sm" onClick={() => fetchQuotations(true)}>Retry</Button>
            </div>
          )}
        </div>
      ) : loadError ? (
        <EmptyState
          tone="error"
          title="Couldn't load quotations"
          description={loadError}
          action={<Button variant="secondary" onClick={() => fetchQuotations(true)}>Retry</Button>}
        />
      ) : quotations.length === 0 && !statusFilter ? (
        <EmptyState
          title="No quotations yet"
          description="Create your first quotation to get started."
          action={canCreate ? <Button onClick={() => setShowCreate(true)}>+ New Quotation</Button> : undefined}
        />
      ) : (
        <>
          {/* Desktop table — gold list-page header band */}
          <div className="crm-list-table hidden md:block bg-white rounded-2xl border border-neutral-200/80 overflow-visible shadow-sm shadow-neutral-900/[0.03]">
            <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-neutral-100">
                  <th className="label-th px-4 py-3 text-left">Ref</th>
                  <th className="label-th px-4 py-3 text-left">Customer</th>
                  <th className="label-th px-4 py-3 text-left">Vehicle</th>
                  <th className="label-th px-4 py-3 text-left">WO#</th>
                  <th className="label-th px-4 py-3 text-left">Items</th>
                  <th className="label-th px-4 py-3 text-left">Total</th>
                  <th className="label-th px-4 py-3 text-left">Status</th>
                  <th className="label-th px-4 py-3 text-left">Created</th>
                  <th className="label-th px-4 py-3 text-left">Actions</th>
                </tr>
              </thead>
              <tbody>
                {quotations.map(q => (
                  <tr key={q.id} className="border-b border-neutral-50 hover:bg-amber-50/30 transition-colors">
                    <td className="px-4 py-3 font-bold text-primary">{q.quotation_ref}</td>
                    <td className="px-4 py-3 text-neutral-700 font-medium">{q.customer_name || '-'}</td>
                    <td className="px-4 py-3 text-neutral-600">{q.vehicle_regno || '-'}</td>
                    <td className="px-4 py-3 text-neutral-600 font-mono text-xs">{q.wo_num || '-'}</td>
                    <td className="px-4 py-3 text-neutral-600 text-center">{q.item_count}</td>
                    <td className="px-4 py-3 text-neutral-700 font-semibold">{formatCurrency(q.total_amount)}</td>
                    <td className="px-4 py-3"><StatusBadge status={q.status.toUpperCase()} /></td>
                    <td className="px-4 py-3 text-neutral-600 font-mono text-xs">{formatDate(q.created_at)}</td>
                    <td className="px-4 py-3">
                      <div className="flex gap-1.5">
                        {['draft', 'sent'].includes(q.status) && (
                          <>
                            <Button variant="ghost" size="compact" onClick={() => handleApprove(q.id)}
                              disabled={!canDo('approve')} title={canDo('approve') ? undefined : 'Not permitted for your role'}
                              className="bg-emerald-50 text-emerald-700 hover:bg-emerald-100">
                              Approve
                            </Button>
                            <Button variant="ghost" size="compact" onClick={() => setRejectDialog({ id: q.id })}
                              disabled={!canDo('reject')} title={canDo('reject') ? undefined : 'Not permitted for your role'}
                              className="bg-red-50 text-red-700 hover:bg-red-100">
                              Reject
                            </Button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {quotations.length === 0 && (
                  <tr><td colSpan={9}>
                    <EmptyState bare title="No quotations match the current filters" />
                  </td></tr>
                )}
              </tbody>
            </table>
            </div>
          </div>

          {/* Mobile: card list */}
          <div className="md:hidden space-y-3">
            {quotations.length === 0 ? (
              <EmptyState title="No quotations match the current filters" />
            ) : (
              quotations.map(q => (
                <div key={q.id} className="bg-white rounded-2xl border border-neutral-200/80 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-bold text-primary text-sm">{q.quotation_ref}</p>
                      <p className="text-xs font-medium text-neutral-600 mt-0.5">{q.customer_name || 'No customer'}</p>
                    </div>
                    <StatusBadge status={q.status.toUpperCase()} />
                  </div>
                  <div className="mt-2 flex items-center gap-3 text-xs font-medium text-neutral-500">
                    <span>{q.vehicle_regno || '-'}</span>
                    {q.wo_num && <><span className="text-neutral-300">|</span><span>WO: {q.wo_num}</span></>}
                  </div>
                  <div className="mt-2 flex items-center justify-between">
                    <span className="text-sm font-bold text-neutral-900">{formatCurrency(q.total_amount)}</span>
                    <span className="text-xs text-neutral-400">{q.item_count} item{q.item_count !== 1 ? 's' : ''}</span>
                  </div>
                  {['draft', 'sent'].includes(q.status) && (
                    <div className="mt-3 flex gap-2 border-t border-neutral-100 pt-3">
                      <Button variant="ghost" size="sm" onClick={() => handleApprove(q.id)}
                        disabled={!canDo('approve')} title={canDo('approve') ? undefined : 'Not permitted for your role'}
                        className="flex-1 bg-emerald-50 text-emerald-700 hover:bg-emerald-100">
                        Approve
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => setRejectDialog({ id: q.id })}
                        disabled={!canDo('reject')} title={canDo('reject') ? undefined : 'Not permitted for your role'}
                        className="flex-1 bg-red-50 text-red-700 hover:bg-red-100">
                        Reject
                      </Button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </>
      )}

      {canCreate && <FAB label="New Quotation" onClick={() => setShowCreate(true)} />}

      <Dialog isOpen={!!rejectDialog} onClose={() => { setRejectDialog(null); setRejectReason(''); }} size="sm">
        <div className="p-5 space-y-4">
          <div>
            <h3 className="text-base font-semibold text-charcoal">Reject Quotation</h3>
            <p className="mt-1 text-sm text-neutral-500">Please provide a reason for rejecting this quotation.</p>
          </div>
          <Textarea
            id="reject-reason"
            label="Reason"
            required
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="Why is this quotation being rejected?"
            rows={3}
          />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => { setRejectDialog(null); setRejectReason(''); }}>Cancel</Button>
            <Button
              variant="destructive"
              onClick={handleRejectConfirm}
              disabled={!rejectReason.trim() || !canDo('reject')}
              title={canDo('reject') ? undefined : 'Not permitted for your role'}
            >
              Reject
            </Button>
          </div>
        </div>
      </Dialog>

      {showRequest && <RequestQuotationModal onClose={() => setShowRequest(false)} />}

      <Modal open={showCreate} onClose={() => setShowCreate(false)} title="New Quotation" size="xl">
        <CreateQuotationForm onClose={() => setShowCreate(false)} onCreated={() => { setShowCreate(false); fetchQuotations(); }} />
      </Modal>
    </div>
  );
}

type DraftItem = QuotationItem & { _key: string };

function makeDraftKey(): string {
  return `item-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function CreateQuotationForm({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [form, setForm] = useState({
    customer_name: '', customer_code: '', vehicle_regno: '', wo_num: '', notes: '', valid_until: '',
  });
  const [items, setItems] = useState<DraftItem[]>([
    { _key: makeDraftKey(), item_type: 'labor', description: '', quantity: 1, unit_price: 0 },
  ]);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const addItem = () => {
    setItems((prev) => [...prev, { _key: makeDraftKey(), item_type: 'labor', description: '', quantity: 1, unit_price: 0 }]);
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
      // eslint-disable-next-line @typescript-eslint/no-unused-vars -- destructure-omit: strip the client-only _key before POST
      const apiItems = items.map(({ _key: _omit, ...rest }) => rest);
      const res = await fetch('/api/quotations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, items: apiItems }),
      });
      if (res.ok) onCreated();
      else setFormError('Failed to create quotation');
    } catch { setFormError('Error creating quotation'); }
    setSubmitting(false);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Input label="Customer Name" required value={form.customer_name} onChange={e => setForm(prev => ({ ...prev, customer_name: e.target.value }))} />
        <Input label="Customer Code" value={form.customer_code} onChange={e => setForm(prev => ({ ...prev, customer_code: e.target.value }))} />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Input label="Vehicle Reg No" value={form.vehicle_regno} onChange={e => setForm(prev => ({ ...prev, vehicle_regno: e.target.value }))} />
        <Input label="Work Order #" value={form.wo_num} onChange={e => setForm(prev => ({ ...prev, wo_num: e.target.value }))} />
      </div>
      <Input label="Valid Until" type="date" value={form.valid_until} onChange={e => setForm(prev => ({ ...prev, valid_until: e.target.value }))} />

      {/* Line Items */}
      <div className="border-t border-neutral-100 pt-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-neutral-700">Line Items</h3>
          <Button type="button" variant="ghost" size="compact" onClick={addItem}>
            + Add Item
          </Button>
        </div>
        <div className="space-y-3">
          {items.map((item, i) => (
            <div key={item._key} className="grid grid-cols-12 gap-2 items-end bg-neutral-50/80 rounded-xl p-3">
              <div className="col-span-12 sm:col-span-2">
                <Select
                  label="Type"
                  value={item.item_type}
                  onChange={e => updateItem(i, 'item_type', e.target.value)}
                  options={[
                    { label: 'Labor', value: 'labor' },
                    { label: 'Material', value: 'material' },
                    { label: 'Service', value: 'service' },
                    { label: 'Other', value: 'other' },
                  ]}
                />
              </div>
              <div className="col-span-12 sm:col-span-4">
                <Input label="Description" required value={item.description} onChange={e => updateItem(i, 'description', e.target.value)} />
              </div>
              <div className="col-span-4 sm:col-span-2">
                <Input label="Qty" type="number" min="0.01" step="0.01" required value={item.quantity} onChange={e => updateItem(i, 'quantity', parseFloat(e.target.value) || 0)} />
              </div>
              <div className="col-span-5 sm:col-span-2">
                <Input label="Unit Price" type="number" min="0" step="0.01" required value={item.unit_price} onChange={e => updateItem(i, 'unit_price', parseFloat(e.target.value) || 0)} />
              </div>
              <div className="col-span-2 sm:col-span-1 text-right">
                <p className="text-xs font-bold text-neutral-400 uppercase">Total</p>
                <p className="mt-1 py-2 text-sm font-bold text-neutral-700">{formatCurrency(item.quantity * item.unit_price)}</p>
              </div>
              <div className="col-span-1 flex items-end justify-center">
                {/* react-doctor-disable-next-line react-doctor/no-gray-on-colored-background -- neutral-500 is default state; on hover text shifts to red-700 paired with bg-red-50 */}
                <button type="button" onClick={() => removeItem(i)} disabled={items.length <= 1}
                  aria-label={`Remove line item ${i + 1}`}
                  className="p-2 rounded-lg text-neutral-500 hover:text-red-700 hover:bg-red-50 transition-colors disabled:opacity-30 disabled:cursor-not-allowed">
                  <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                  </svg>
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Totals */}
        <div className="mt-4 flex flex-col items-end gap-1 text-sm">
          <div className="flex gap-8"><span className="text-neutral-500 font-medium">Subtotal:</span><span className="font-bold text-neutral-700 w-28 text-right">{formatCurrency(subtotal)}</span></div>
          <div className="flex gap-8"><span className="text-neutral-500 font-medium">Tax (9%):</span><span className="font-bold text-neutral-700 w-28 text-right">{formatCurrency(tax)}</span></div>
          <div className="flex gap-8 border-t border-neutral-200 pt-1 mt-1"><span className="text-neutral-900 font-bold">Total:</span><span className="font-bold text-neutral-900 w-28 text-right">{formatCurrency(total)}</span></div>
        </div>
      </div>

      <Textarea label="Notes" rows={3} value={form.notes} onChange={e => setForm(prev => ({ ...prev, notes: e.target.value }))} placeholder="Additional notes..." />

      {formError && (
        <p className="text-xs font-medium text-red-600">{formError}</p>
      )}

      <div className="flex gap-3 justify-end pt-3 border-t border-neutral-100">
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <Button type="submit" loading={submitting}>
          {submitting ? 'Creating...' : 'Create Quotation'}
        </Button>
      </div>
    </form>
  );
}
