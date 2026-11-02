'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/spinner';
import NewQuotationForm, { type NewQuotationFormProps } from './NewQuotationForm';
import QuotationCard from './QuotationCard';
import { ApiError, postJson, type Approver, type NewQuotationPayload, type Quotation } from './quotationPanelShared';

/* ----------------------------------------------------------------------------
 * QuotationPanel — workshop job quotations dialog.
 *
 * Lists quotations for a workshop job (GET /api/workshop/[id]/quotations),
 * lets the user raise a new quotation (dynamic line items + 9% GST), and
 * approve / reject PENDING quotations. Decision buttons are hidden once the
 * server answers 403 — the server error message is surfaced inline instead.
 * -------------------------------------------------------------------------- */

interface QuotationPanelProps {
  jobId: string;
  vehicleNumber: string;
  onClose: () => void;
}

function PanelHeader({ vehicleNumber, isLoading, count }: { vehicleNumber: string; isLoading: boolean; count: number }) {
  return (
    <div>
      <h3 className="text-sm font-semibold text-ink">Quotations — {vehicleNumber}</h3>
      <p className="text-xs text-neutral-400">
        {isLoading ? 'Loading…' : `${count} quotation${count === 1 ? '' : 's'}`}
      </p>
    </div>
  );
}

function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="rounded-xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] p-4 text-center space-y-2">
      <p className="text-xs text-[var(--status-danger-fg)]">{message}</p>
      <Button variant="outline" size="sm" onClick={onRetry}>Retry</Button>
    </div>
  );
}

interface CreateControls {
  isPending: boolean;
  error: string | null;
  onSubmit: NewQuotationFormProps['onSubmit'];
  onCancel: () => void;
  onOpen: () => void;
}

interface QuotationListBodyProps {
  quotations: Quotation[];
  approvers: Approver[];
  approverNameFor: (userId: number | null) => string | null;
  canDecide: boolean;
  canSubmit: boolean;
  showForm: boolean;
  decisionPendingFor: (qid: number) => boolean;
  decisionErrorFor: (qid: number) => string | null;
  onApprove: (qid: number) => void;
  onReject: (qid: number, reason: string) => void;
  create: CreateControls;
}

/** Quotation cards + empty message + the new-quotation form / toggle button. */
function QuotationListBody({
  quotations,
  approvers,
  approverNameFor,
  canDecide,
  canSubmit,
  showForm,
  decisionPendingFor,
  decisionErrorFor,
  onApprove,
  onReject,
  create,
}: QuotationListBodyProps) {
  return (
    <>
      {quotations.length === 0 && !showForm && (
        <p className="py-6 text-center text-sm text-neutral-400">
          No quotations yet for this job.
        </p>
      )}
      {quotations.map((q) => (
        <QuotationCard
          key={q.id}
          quotation={q}
          assignedApproverName={approverNameFor(q.assignedApprover)}
          canDecide={canDecide}
          decisionPending={decisionPendingFor(q.id)}
          decisionError={decisionErrorFor(q.id)}
          onApprove={() => onApprove(q.id)}
          onReject={(reason) => onReject(q.id, reason)}
        />
      ))}

      {showForm ? (
        <NewQuotationForm
          approvers={approvers}
          onSubmit={create.onSubmit}
          onCancel={create.onCancel}
          isPending={create.isPending}
          error={create.error}
          canSubmit={canSubmit}
        />
      ) : (
        <Button
          variant="outline"
          size="sm"
          onClick={create.onOpen}
          disabled={!canSubmit}
          title={canSubmit ? undefined : 'Not permitted for your role'}
        >
          + New Quotation
        </Button>
      )}
    </>
  );
}

/* --------------------------------- panel --------------------------------- */

export default function QuotationPanel({ jobId, vehicleNumber, onClose }: QuotationPanelProps) {
  const queryClient = useQueryClient();
  const { canDo } = useModulePermissions('workshop');
  const [showForm, setShowForm] = useState(false);
  // Once the server answers 403 on approve/reject, hide decision controls.
  const [canDecide, setCanDecide] = useState(true);
  const [decisionError, setDecisionError] = useState<{ qid: number; message: string } | null>(null);

  const { data, isLoading, isError, error, refetch } = useQuery<{ success: boolean; data: Quotation[] }>({
    queryKey: ['workshop-quotations', jobId],
    queryFn: async () => {
      const res = await fetch(`/api/workshop/${jobId}/quotations`);
      if (!res.ok) throw new Error(`Failed to load quotations (${res.status})`);
      return res.json();
    },
    retry: 1,
    refetchOnWindowFocus: false,
  });

  // Approver pool — drives the "Assign approver" select and the
  // "Awaiting: {name}" label on pending quotations.
  const { data: approversData } = useQuery<{ success: boolean; data: Approver[] }>({
    queryKey: ['quotation-approvers'],
    queryFn: async () => {
      const res = await fetch('/api/settings/quotation-approvers');
      if (!res.ok) throw new Error('Failed to load approvers');
      return res.json();
    },
    staleTime: 60_000,
  });
  const approvers = approversData?.data ?? [];
  const approverName = (userId: number | null) =>
    userId == null ? null : approvers.find((a) => a.userId === userId)?.name ?? `User #${userId}`;

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['workshop-quotations', jobId] });
    queryClient.invalidateQueries({ queryKey: ['workshop'] });
  };

  // react-doctor-disable-next-line react-doctor/query-mutation-missing-invalidation -- onSuccess calls invalidate(), refreshing ['workshop-quotations', jobId] and ['workshop']
  const createMutation = useMutation({
    mutationFn: (payload: NewQuotationPayload) => postJson(`/api/workshop/${jobId}/quotations`, payload),
    onSuccess: () => {
      invalidate();
      setShowForm(false);
    },
  });

  const handleDecisionError = (qid: number) => (err: unknown) => {
    if (err instanceof ApiError && err.status === 403) setCanDecide(false);
    setDecisionError({ qid, message: err instanceof Error ? err.message : 'Request failed' });
  };

  // react-doctor-disable-next-line react-doctor/query-mutation-missing-invalidation -- onSuccess is invalidate(), refreshing ['workshop-quotations', jobId] and ['workshop']
  const approveMutation = useMutation({
    mutationFn: (qid: number) => postJson(`/api/workshop/quotations/${qid}/approve`),
    onMutate: () => setDecisionError(null),
    onSuccess: invalidate,
  });

  // react-doctor-disable-next-line react-doctor/query-mutation-missing-invalidation -- onSuccess is invalidate(), refreshing ['workshop-quotations', jobId] and ['workshop']
  const rejectMutation = useMutation({
    mutationFn: ({ qid, reason }: { qid: number; reason: string }) =>
      postJson(`/api/workshop/quotations/${qid}/reject`, { reason }),
    onMutate: () => setDecisionError(null),
    onSuccess: invalidate,
  });

  const quotations = data?.data ?? [];
  const decisionPendingFor = (qid: number) =>
    (approveMutation.isPending && approveMutation.variables === qid) ||
    (rejectMutation.isPending && rejectMutation.variables?.qid === qid);
  const decisionErrorFor = (qid: number) => (decisionError?.qid === qid ? decisionError.message : null);
  const decideAllowed = canDecide && canDo('decide-quotation');
  const createError = createMutation.isError ? createMutation.error.message : null;
  const loadErrorMessage = error instanceof Error ? error.message : 'Failed to load quotations.';

  return (
    <Dialog
      isOpen
      onClose={onClose}
      variant="modal"
      size="lg"
      ariaLabel={`Quotations for ${vehicleNumber}`}
      header={<PanelHeader vehicleNumber={vehicleNumber} isLoading={isLoading} count={quotations.length} />}
    >
      <div className="px-6 py-4 space-y-3">
        {isError ? (
          <LoadError message={loadErrorMessage} onRetry={() => refetch()} />
        ) : isLoading ? (
          <div className="flex justify-center py-8"><Spinner /></div>
        ) : (
          <QuotationListBody
            quotations={quotations}
            approvers={approvers}
            approverNameFor={approverName}
            canDecide={decideAllowed}
            canSubmit={canDo('submit-quotation')}
            showForm={showForm}
            decisionPendingFor={decisionPendingFor}
            decisionErrorFor={decisionErrorFor}
            onApprove={(qid) => approveMutation.mutate(qid, { onError: handleDecisionError(qid) })}
            onReject={(qid, reason) => rejectMutation.mutate({ qid, reason }, { onError: handleDecisionError(qid) })}
            create={{
              isPending: createMutation.isPending,
              error: createError,
              onSubmit: (items, notes, approverId) => createMutation.mutate({ items, notes, approverId }),
              onCancel: () => { setShowForm(false); createMutation.reset(); },
              onOpen: () => setShowForm(true),
            }}
          />
        )}
      </div>
    </Dialog>
  );
}
