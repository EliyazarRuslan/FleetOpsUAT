'use client';

import { useState, useId } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import Textarea from '@/components/ui/textarea';
import { toast } from '@/components/ui/Toast';
import ApprovalCardSummary from './ApprovalCardSummary';
import ApprovalHistory from './ApprovalHistory';
import RejectReasonDialog from './RejectReasonDialog';
import { MY_APPROVALS_KEY } from '../_lib/query-keys';

/** A pending approval item. Mirrors src/server/workflow/types.ts's PendingItem. */
export interface PendingItem {
  instanceId: number;
  processId: number;
  objectType: string;
  objectId: string;
  currentStepKey: string | null;
  status: string;
  assignedUserId: number | null;
  initiatedBy: number;
  initiatorName: string | null;
  createdAt: string | null;
  /** SLA fields (SLA-03) — used to render the overdue/due-soon indicator. */
  dueAt: string | null;
  slaMinutes: number | null;
  /** Resolved from the target object by the API (vehicle · job number), so the
   *  card reads as work rather than as a cuid. Absent for object types with no
   *  resolver, or when the row has since been deleted. */
  title?: string;
  subtitle?: string;
  /** Who asked for the change, when the object records it separately from the
   *  workflow initiator (e.g. a mobile CCR reopen request). */
  requestedBy?: string;
}

interface ApprovalQueueCardProps {
  item: PendingItem;
}

/**
 * A single pending approval. Exposes Approve (with optional inline comment) and
 * Reject (modal with a required reason). On success it toasts and invalidates
 * the my-approvals query so the item drops out of the queue. A disclosure
 * reveals the workflow history, which only fetches once opened.
 */
export default function ApprovalQueueCard({ item }: ApprovalQueueCardProps) {
  const queryClient = useQueryClient();
  const [showComment, setShowComment] = useState(false);
  const [comment, setComment] = useState('');
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);

  const reasonId = useId();
  const reasonFieldId = `${reasonId}-reason`;

  // Move focus to the reason field. Looked up by id so we don't depend on the
  // Textarea primitive forwarding a ref (it doesn't declare one). Dialog focuses
  // its first focusable child on open; this re-focuses on a validation miss.
  const focusReason = () => {
    const el = document.getElementById(reasonFieldId) as HTMLTextAreaElement | null;
    el?.focus();
  };

  const approveMutation = useMutation({
    mutationFn: async () => {
      const trimmed = comment.trim();
      const res = await fetch(`/api/workflow/instances/${item.instanceId}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(trimmed ? { comment: trimmed } : {}),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => null);
        throw new Error((j as { error?: string } | null)?.error || 'Failed to approve');
      }
      const json = await res.json();
      if (!json?.success) throw new Error(json?.error || 'Failed to approve');
      return json;
    },
    onSuccess: () => {
      toast.success('Approved');
      queryClient.invalidateQueries({ queryKey: MY_APPROVALS_KEY });
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : 'Failed to approve');
    },
  });

  const rejectMutation = useMutation({
    mutationFn: async (rejectReason: string) => {
      const res = await fetch(`/api/workflow/instances/${item.instanceId}/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: rejectReason }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => null);
        throw new Error((j as { error?: string } | null)?.error || 'Failed to reject');
      }
      const json = await res.json();
      if (!json?.success) throw new Error(json?.error || 'Failed to reject');
      return json;
    },
    onSuccess: () => {
      toast.success('Rejected');
      setRejectOpen(false);
      setReason('');
      setReasonError(null);
      queryClient.invalidateQueries({ queryKey: MY_APPROVALS_KEY });
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : 'Failed to reject');
    },
  });

  const busy = approveMutation.isPending || rejectMutation.isPending;

  const handleRejectSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = reason.trim();
    if (!trimmed) {
      setReasonError('A reason is required to reject.');
      focusReason();
      return;
    }
    setReasonError(null);
    rejectMutation.mutate(trimmed);
  };

  const closeReject = () => {
    if (rejectMutation.isPending) return;
    setRejectOpen(false);
    setReasonError(null);
  };

  return (
    <article className="card group p-4 transition-shadow hover:shadow-md">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <ApprovalCardSummary item={item} />

        <div className="flex shrink-0 items-center gap-2">
          <Button
            variant="command"
            size="sm"
            onClick={() => setRejectOpen(true)}
            disabled={busy}
          >
            Reject
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => approveMutation.mutate()}
            loading={approveMutation.isPending}
            disabled={busy}
          >
            Approve
          </Button>
        </div>
      </div>

      {/* Optional approval comment — opt-in to keep the resting card uncluttered. */}
      <div className="mt-3">
        {showComment ? (
          <Textarea
            label="Approval note (optional)"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            rows={2}
            placeholder="Add an optional note for the record…"
            disabled={busy}
          />
        ) : (
          <button
            type="button"
            onClick={() => setShowComment(true)}
            className="text-xs font-medium text-neutral-500 underline-offset-2 hover:text-[var(--color-primary-dark)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)] focus-visible:ring-offset-1 rounded"
          >
            + Add approval note
          </button>
        )}
      </div>

      {/* History disclosure */}
      <div className="mt-3 border-t border-neutral-100 pt-3">
        <button
          type="button"
          onClick={() => setHistoryOpen((v) => !v)}
          aria-expanded={historyOpen}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-500 transition-colors hover:text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)] focus-visible:ring-offset-1 rounded"
        >
          <svg
            className={`size-3.5 transition-transform ${historyOpen ? 'rotate-90' : ''}`}
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
            aria-hidden
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
          </svg>
          {historyOpen ? 'Hide history' : 'View history'}
        </button>
        {historyOpen && (
          <div className="mt-3">
            <ApprovalHistory instanceId={item.instanceId} enabled={historyOpen} />
          </div>
        )}
      </div>

      {/* Reject reason modal */}
      <RejectReasonDialog
        item={item}
        open={rejectOpen}
        idPrefix={reasonId}
        reasonFieldId={reasonFieldId}
        reason={reason}
        reasonError={reasonError}
        pending={rejectMutation.isPending}
        onReasonChange={(value) => {
          setReason(value);
          if (reasonError) setReasonError(null);
        }}
        onSubmit={handleRejectSubmit}
        onClose={closeReject}
      />
    </article>
  );
}
