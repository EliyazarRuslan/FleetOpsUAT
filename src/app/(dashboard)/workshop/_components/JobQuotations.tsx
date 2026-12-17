'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/spinner';
import { fmtCount } from '@/lib/format/number';
import NewQuotationForm, { type NewQuotationFormProps } from './NewQuotationForm';
import QuotationCard from './QuotationCard';
import { ApiError, postJson, type Approver, type NewQuotationPayload, type Quotation } from './quotationPanelShared';

/* ----------------------------------------------------------------------------
 * JobQuotations — a workshop job's quotations, used inside the Quotations
 * dialog and the job detail drawer.
 *
 * Lists quotations (GET /api/workshop/[id]/quotations), lets the user raise a
 * new one (line items + 9% GST), and approve / reject PENDING ones. Decision
 * buttons are hidden once the server answers 403 — the server error message
 * is surfaced inline instead.
 * -------------------------------------------------------------------------- */

interface JobQuotationsProps {
  jobId: string;
  /** Unsaved new-quotation input — the container guards closing on it. */
  onDirtyChange?: (dirty: boolean) => void;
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
  onDirtyChange?: (dirty: boolean) => void;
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
        <p className="py-6 text-center text-sm text-neutral-500">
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
          onDirtyChange={create.onDirtyChange}
        />
      ) : (
        <Button
          variant="outline"
          size="sm"
          onClick={create.onOpen}
          disabled={!canSubmit}
          title={canSubmit ? undefined : 'Not permitted for your role'}
        >
          + New quotation
        </Button>
      )}
    </>
  );
}

export default function JobQuotations({ jobId, onDirtyChange }: JobQuotationsProps) {
  const queryClient = useQueryClient();
  const { canDo } = useModulePermissions('workshop');
  const [showForm, setShowForm] = useState(false);
  const closeForm = () => { setShowForm(false); onDirtyChange?.(false); };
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
      closeForm();
    },
  });

  const handleDecisionError = (qid: number) => (err: unknown) => {
    if (err instanceof ApiError && err.status === 403) setCanDecide(false);
    setDecisionError({ qid, message: err instanceof Error ? err.message : 'Request failed' });
  };

  // react-doctor-disable-next-line react-doctor/query-mutation-missing-invalidation -- onSuccess is invalidate(), refreshing ['workshop-quotations', jobId] and ['workshop']
  const approveMutation = useMutation({
    // Bound to the revision on the card when known: a quote amended since answers 409.
    mutationFn: ({ qid, expectedRevision }: { qid: number; expectedRevision: number | null }) =>
      postJson(`/api/workshop/quotations/${qid}/approve`, expectedRevision == null ? undefined : { expectedRevision }),
    onMutate: () => setDecisionError(null),
    onSuccess: invalidate,
    // 409 (amended / decided meanwhile): reload so the card shows the latest lines.
    onError: (err) => { if (err instanceof ApiError && err.status === 409) invalidate(); },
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
    (approveMutation.isPending && approveMutation.variables?.qid === qid) ||
    (rejectMutation.isPending && rejectMutation.variables?.qid === qid);
  const decisionErrorFor = (qid: number) => (decisionError?.qid === qid ? decisionError.message : null);
  const decideAllowed = canDecide && canDo('decide-quotation');
  const createError = createMutation.isError ? createMutation.error.message : null;
  const loadErrorMessage = error instanceof Error ? error.message : 'Failed to load quotations.';

  return (
    <div className="space-y-3">
      <p className="text-xs text-neutral-500" aria-live="polite">
        {isLoading ? 'Loading quotations…' : fmtCount(quotations.length, 'quotation')}
      </p>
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
          onApprove={(qid) => approveMutation.mutate(
            { qid, expectedRevision: quotations.find((q) => q.id === qid)?.revision ?? null },
            { onError: handleDecisionError(qid) },
          )}
          onReject={(qid, reason) => rejectMutation.mutate({ qid, reason }, { onError: handleDecisionError(qid) })}
          create={{
            isPending: createMutation.isPending,
            error: createError,
            onSubmit: (items, notes, approverId) => createMutation.mutate({ items, notes, approverId }),
            onCancel: () => { closeForm(); createMutation.reset(); },
            onOpen: () => setShowForm(true),
            onDirtyChange,
          }}
        />
      )}
    </div>
  );
}
