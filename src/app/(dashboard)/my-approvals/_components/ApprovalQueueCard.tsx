'use client';

import { useState, useId } from 'react';
import Button from '@/components/ui/Button';
import Textarea from '@/components/ui/textarea';
import { RowActions } from '@/components/ui/table';
import ApprovalCardSummary from './ApprovalCardSummary';
import ApprovalHistory from './ApprovalHistory';
import RejectReasonDialog from './RejectReasonDialog';
import { itemTitle } from './approvalCard.helpers';
import { useApprovalDecision } from './useApprovalDecision';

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
 * A single pending approval, laid out as a full-width row. Approve is the one
 * visible action; Reject (modal with a required reason), the optional approval
 * note and the workflow history sit behind "⋮". History only fetches once
 * opened.
 */
export default function ApprovalQueueCard({ item }: ApprovalQueueCardProps) {
  const [showComment, setShowComment] = useState(false);
  const [comment, setComment] = useState('');
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);

  const reasonId = useId();
  const reasonFieldId = `${reasonId}-reason`;
  const noteFieldId = `${reasonId}-note`;

  const { approve, reject, busy } = useApprovalDecision(item.instanceId, () => {
    setRejectOpen(false);
    setReason('');
    setReasonError(null);
  });

  // Move focus to the reason field. Looked up by id so we don't depend on the
  // Textarea primitive forwarding a ref (it doesn't declare one). Dialog focuses
  // its first focusable child on open; this re-focuses on a validation miss.
  const focusReason = () => {
    const el = document.getElementById(reasonFieldId) as HTMLTextAreaElement | null;
    el?.focus();
  };

  const handleRejectSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = reason.trim();
    if (!trimmed) {
      setReasonError('A reason is required to reject.');
      focusReason();
      return;
    }
    setReasonError(null);
    reject.mutate(trimmed);
  };

  const closeReject = () => {
    if (reject.isPending) return;
    setRejectOpen(false);
    setReasonError(null);
  };

  // Removing the note clears it, so a hidden note is never sent with Approve.
  const toggleNote = () => {
    if (showComment) setComment('');
    setShowComment(!showComment);
  };

  const title = itemTitle(item);

  return (
    <article className="card p-4" aria-label={title}>
      <div className="flex items-start gap-4">
        <ApprovalCardSummary item={item} />
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            variant="primary"
            size="sm"
            onClick={() => approve.mutate(comment)}
            loading={approve.isPending}
            disabled={busy}
          >
            Approve
          </Button>
          <RowActions
            ariaLabel={`More actions for ${title}`}
            items={[
              { label: 'Reject', onClick: () => setRejectOpen(true), disabled: busy, danger: true },
              {
                label: showComment ? 'Remove approval note' : 'Add approval note',
                onClick: toggleNote,
                disabled: busy,
                separated: true,
              },
              { label: historyOpen ? 'Hide history' : 'View history', onClick: () => setHistoryOpen((v) => !v) },
            ]}
          />
        </div>
      </div>

      {/* Optional approval note — opt-in to keep the resting row uncluttered. */}
      {showComment && (
        <div className="mt-3">
          <Textarea
            id={noteFieldId}
            label="Approval note (optional)"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            rows={2}
            placeholder="Add an optional note for the record…"
            disabled={busy}
          />
        </div>
      )}

      {historyOpen && (
        <div className="mt-3 border-t border-[var(--color-warm-border)] pt-3">
          <h3 className="mb-2 text-sm font-semibold text-charcoal">History</h3>
          <ApprovalHistory instanceId={item.instanceId} enabled={historyOpen} />
        </div>
      )}

      <RejectReasonDialog
        item={item}
        open={rejectOpen}
        idPrefix={reasonId}
        reasonFieldId={reasonFieldId}
        reason={reason}
        reasonError={reasonError}
        pending={reject.isPending}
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
