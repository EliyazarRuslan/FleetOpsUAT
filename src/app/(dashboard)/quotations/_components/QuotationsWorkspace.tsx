'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import FAB from '@/components/ui/fab';
import Page from '@/components/ui/Page';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import Select from '@/components/ui/Select';
import Pagination from '@/components/ui/Pagination';
import { toast } from '@/components/ui/Toast';
import ExportButton from '@/components/ui/ExportButton';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import { usePageParam, useUrlString } from '@/hooks/useUrlState';
import RequestQuotationModal from './RequestQuotationModal';
import CreateQuotationModal from './CreateQuotationForm';
import QuotationsListSection from './QuotationsListSection';
import RejectQuotationDialog from './RejectQuotationDialog';
import QuotationStats from './QuotationStats';
import { quotationSummary } from './quotationSummary';
import { QUOTATIONS_PAGE_SIZE, useQuotationsList, type QuotationsPage } from './useQuotationsList';
import { STATUS_FILTER_OPTIONS, notPermitted, quotationsHeaderDescription, quotationsListPhase, type Quotation } from './types';

async function decide(id: number, action: 'approve' | 'reject', reason: string | null): Promise<void> {
  const res = await fetch(`/api/quotations/${id}/approve`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, reason }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error((body as { error?: string }).error || `Failed to ${action} quotation`);
  }
}

/** Approve / reject with toasts and an inline error; refreshes the list after a decision. */
function useDecisions(onDone: () => void) {
  const [actionError, setActionError] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<Quotation | null>(null);
  const [reason, setReason] = useState('');
  const run = async (q: Quotation, action: 'approve' | 'reject', why: string | null) => {
    setActionError(null);
    try {
      await decide(q.id, action, why);
      toast.success(action === 'approve' ? `Approved ${q.quotation_ref}` : `Rejected ${q.quotation_ref}`);
      onDone();
    } catch (e) {
      const message = e instanceof Error ? e.message : `Failed to ${action} quotation`;
      toast.error(message);
      setActionError(message);
    }
  };
  const closeReject = () => { setRejecting(null); setReason(''); };
  return {
    actionError,
    clearError: () => setActionError(null),
    approve: (q: Quotation) => run(q, 'approve', null),
    rejecting,
    reason,
    setReason,
    startReject: setRejecting,
    closeReject,
    confirmReject: () => {
      if (rejecting) void run(rejecting, 'reject', reason.trim());
      closeReject();
    },
  };
}

interface ListQuery {
  data?: QuotationsPage;
  isPending: boolean;
  isError: boolean;
  error: unknown;
}

/** Render-only figures from the list query, kept out of the component so it stays flat. */
function listView(query: ListQuery, status: string) {
  const quotations = query.data?.quotations ?? [];
  const pagination = query.data?.pagination;
  const loadError = query.isError ? (query.error instanceof Error ? query.error.message : 'Failed to load quotations') : null;
  return {
    quotations,
    pagination,
    total: pagination?.total ?? 0,
    pageCount: Math.max(1, pagination?.pages ?? 1),
    loadError,
    phase: quotationsListPhase({ loading: query.isPending, loadError, count: quotations.length, statusFilter: status }),
  };
}

// react-doctor-disable-next-line react-doctor/no-giant-component -- orchestration: header, stats, filter, list, pager and three dialogs; each is its own component
export default function QuotationsWorkspace() {
  const { canCreate, canDo } = useModulePermissions('quotations');
  const queryClient = useQueryClient();
  const [status, setStatus] = useUrlString('status', { resetPage: true });
  const [page, setPage] = usePageParam();
  const [showCreate, setShowCreate] = useState(false);
  const [showRequest, setShowRequest] = useState(false);
  const { query, slowLoad } = useQuotationsList(status, page);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['quotations'] });
  const decisions = useDecisions(refresh);

  const { quotations, pagination, total, pageCount, loadError, phase } = listView(query, status);
  // One "New quotation" entry point: the empty state owns it when there is nothing yet.
  const showCreateAction = canCreate && phase !== 'empty';

  return (
    <Page>
      <PageHeader
        title="Quotations"
        description={pagination ? quotationsHeaderDescription(total, pagination.pages) : undefined}
        actions={
          <>
            <ExportButton
              loadedCount={quotations.length}
              totalCount={pagination?.total}
              items={[{ type: 'quotations', label: 'Quotations' }]}
              rowCount={pagination && !status ? total : undefined}
              disabled={!canDo('export')}
              title={notPermitted(canDo('export'))}
            />
            <Button variant="command" onClick={() => setShowRequest(true)} className="hidden md:inline-flex">
              Request from workshop
            </Button>
            {showCreateAction && (
              <Button onClick={() => setShowCreate(true)} className="hidden md:inline-flex">
                New quotation
              </Button>
            )}
          </>
        }
      />

      {pagination && <QuotationStats stats={quotationSummary(quotations)} />}

      {decisions.actionError && (
        <ErrorInlineAlert
          className="w-full"
          message={decisions.actionError}
          action={
            <Button variant="ghost" size="compact" onClick={decisions.clearError} aria-label="Dismiss error">
              <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
            </Button>
          }
        />
      )}

      <div className="flex gap-2 pb-1">
        <Select
          facet
          aria-label="Filter quotation status"
          value={status}
          onChange={(e) => setStatus(e.target.value || null)}
          options={STATUS_FILTER_OPTIONS}
          className="w-56 shrink-0"
        />
      </div>

      <QuotationsListSection
        phase={phase}
        slowLoad={slowLoad}
        loadError={loadError}
        quotations={quotations}
        canCreate={canCreate}
        canDo={canDo}
        onRetry={() => query.refetch()}
        onCreate={() => setShowCreate(true)}
        onApprove={(id) => { const q = quotations.find((x) => x.id === id); if (q) void decisions.approve(q); }}
        onReject={(id) => decisions.startReject(quotations.find((x) => x.id === id) ?? null)}
      />

      {showCreateAction && <FAB label="New quotation" onClick={() => setShowCreate(true)} />}
      {pagination && (
        <Pagination page={pagination.page} pageCount={pageCount} onPage={setPage} total={total} pageSize={QUOTATIONS_PAGE_SIZE} noun="quotation" />
      )}

      <RejectQuotationDialog
        isOpen={decisions.rejecting !== null}
        quotationRef={decisions.rejecting?.quotation_ref}
        reason={decisions.reason}
        onReasonChange={decisions.setReason}
        onClose={decisions.closeReject}
        onConfirm={decisions.confirmReject}
        canReject={canDo('reject')}
      />

      {showRequest && <RequestQuotationModal onClose={() => setShowRequest(false)} />}

      <CreateQuotationModal
        open={showCreate}
        onClose={() => setShowCreate(false)}
        onCreated={() => { setShowCreate(false); toast.success('Quotation saved as a draft'); void refresh(); }}
      />
    </Page>
  );
}
