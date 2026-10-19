'use client';

import { useState, useId } from 'react';
import Button from '@/components/ui/Button';
import Textarea from '@/components/ui/textarea';
import { RowActions } from '@/components/ui/table';
import ApprovalCardSummary from './ApprovalCardSummary';
import ApprovalHistory from './ApprovalHistory';
import RejectReasonDialog from './RejectReasonDialog';
import ReviewDrawer from '@/app/(dashboard)/workshop/_components/quotation-review/ReviewDrawer';
import { itemTitle, requesterName } from './approvalCard.helpers';
import { useApprovalDecision } from './useApprovalDecision';
import { useRejectFlow } from './useRejectFlow';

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
 * A single pending approval, laid out as a full-width row: what it is, then
 * an optional note box directly above the Reject / Approve buttons. The note
 * goes with Approve and pre-fills the reject reason. Workflow history sits
 * behind "⋮" and only fetches once opened.
 */
function DecisionBar({
  noteFieldId,
  comment,
  onComment,
  busy,
  approving,
  onApprove,
  onReject,
}: {
  noteFieldId: string;
  comment: string;
  onComment: (value: string) => void;
  busy: boolean;
  approving: boolean;
  onApprove: () => void;
  onReject: () => void;
}) {
  return (
    <div className="mt-3 flex flex-col gap-2">
      <Textarea
        id={noteFieldId}
        label="Note (optional)"
        value={comment}
        onChange={(e) => onComment(e.target.value)}
        rows={2}
        placeholder="Add a note for the record…"
        disabled={busy}
      />
      <div className="flex justify-end gap-2">
        <Button variant="command" size="sm" onClick={onReject} disabled={busy}>
          Reject
        </Button>
        <Button variant="primary" size="sm" onClick={onApprove} loading={approving} disabled={busy}>
          Approve
        </Button>
      </div>
    </div>
  );
}

export default function ApprovalQueueCard({ item }: ApprovalQueueCardProps) {
  const [comment, setComment] = useState('');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const idPrefix = useId();
  const quotationId = item.objectType === 'QUOTATION' ? Number(item.objectId) : NaN;
  const canReview = Number.isInteger(quotationId) && quotationId > 0;
  const reasonFieldId = `${idPrefix}-reason`;
  const rejectFlow = useRejectFlow(reasonFieldId);
  const { approve, reject, busy } = useApprovalDecision(item.instanceId, rejectFlow.reset);

  const handleRejectSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const reason = rejectFlow.validReason();
    if (reason) reject.mutate(reason);
  };

  const title = itemTitle(item);

  return (
    <article className="card p-4" aria-label={title}>
      <div className="flex items-start gap-4">
        <ApprovalCardSummary item={item} />
        {canReview && (
          <Button variant="command" size="sm" onClick={() => setReviewing(true)}>
            Review quote
          </Button>
        )}
        <RowActions
          ariaLabel={`More actions for ${title}`}
          items={[{ label: historyOpen ? 'Hide history' : 'View history', onClick: () => setHistoryOpen((v) => !v) }]}
        />
      </div>

      <DecisionBar
        noteFieldId={`${idPrefix}-note`}
        comment={comment}
        onComment={setComment}
        busy={busy}
        approving={approve.isPending}
        onApprove={() => approve.mutate(comment)}
        onReject={() => rejectFlow.start(comment)}
      />

      {historyOpen && (
        <div className="mt-3 border-t border-[var(--color-warm-border)] pt-3">
          <h3 className="mb-2 text-sm font-semibold text-charcoal">History</h3>
          <ApprovalHistory instanceId={item.instanceId} enabled={historyOpen} requester={requesterName(item)} />
        </div>
      )}

      {reviewing && <ReviewDrawer quotationId={quotationId} knownAssignee onClose={() => setReviewing(false)} />}

      <RejectReasonDialog
        item={item}
        open={rejectFlow.open}
        idPrefix={idPrefix}
        reasonFieldId={reasonFieldId}
        reason={rejectFlow.reason}
        reasonError={rejectFlow.error}
        pending={reject.isPending}
        onReasonChange={rejectFlow.changeReason}
        onSubmit={handleRejectSubmit}
        onClose={() => rejectFlow.close(reject.isPending)}
      />
    </article>
  );
}
