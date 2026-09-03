'use client';

import { useState, useEffect, useCallback } from 'react';
import Modal from '@/components/ui/modal';
import FAB from '@/components/ui/fab';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import Select from '@/components/ui/Select';
import { toast } from '@/components/ui/Toast';
import ExportButton from '@/components/ui/ExportButton';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import RequestQuotationModal from './_components/RequestQuotationModal';
import CreateQuotationForm from './_components/CreateQuotationForm';
import QuotationsListSection from './_components/QuotationsListSection';
import RejectQuotationDialog from './_components/RejectQuotationDialog';
import QuotationStats from './_components/QuotationStats';
import { notPermitted, quotationCountLabel, quotationsListPhase, type Quotation } from './_components/types';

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

  const closeRejectDialog = () => { setRejectDialog(null); setRejectReason(''); };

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
        description={quotationCountLabel(pagination.total)}
        actions={
          <>
            <ExportButton
              items={[{ type: 'quotations', label: 'Quotations' }]}
              disabled={!canDo('export')}
              title={notPermitted(canDo('export'))}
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

      <QuotationStats stats={stats} />

      {actionError && (
        <ErrorInlineAlert
          className="w-full"
          message={actionError}
          action={
            <Button variant="ghost" size="compact" onClick={() => setActionError(null)} aria-label="Dismiss error">
              <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
            </Button>
          }
        />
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

      <QuotationsListSection
        phase={quotationsListPhase({ loading, loadError, count: quotations.length, statusFilter })}
        slowLoad={slowLoad}
        loadError={loadError}
        quotations={quotations}
        canCreate={canCreate}
        canDo={canDo}
        onRetry={() => fetchQuotations(true)}
        onCreate={() => setShowCreate(true)}
        onApprove={handleApprove}
        onReject={(id) => setRejectDialog({ id })}
      />

      {canCreate && <FAB label="New Quotation" onClick={() => setShowCreate(true)} />}

      <RejectQuotationDialog
        isOpen={!!rejectDialog}
        reason={rejectReason}
        onReasonChange={setRejectReason}
        onClose={closeRejectDialog}
        onConfirm={handleRejectConfirm}
        canReject={canDo('reject')}
      />

      {showRequest && <RequestQuotationModal onClose={() => setShowRequest(false)} />}

      <Modal open={showCreate} onClose={() => setShowCreate(false)} title="New Quotation" size="xl">
        <CreateQuotationForm onClose={() => setShowCreate(false)} onCreated={() => { setShowCreate(false); fetchQuotations(); }} />
      </Modal>
    </div>
  );
}
