'use client';

import Button from '@/components/ui/Button';
import Dialog from '@/components/ui/Dialog';
import Textarea from '@/components/ui/textarea';
import { UNKNOWN_REQUESTER, itemTitle, requesterLabel } from './approvalCard.helpers';
import type { PendingItem } from './ApprovalQueueCard';

interface RejectReasonDialogProps {
  item: PendingItem;
  open: boolean;
  /** Shared id prefix (from `useId`) for the title, form and reason field. */
  idPrefix: string;
  reasonFieldId: string;
  reason: string;
  reasonError: string | null;
  pending: boolean;
  onReasonChange: (value: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  onClose: () => void;
}

/** Reject modal with a required reason. The parent owns state and the mutation. */
export default function RejectReasonDialog({
  item,
  open,
  idPrefix,
  reasonFieldId,
  reason,
  reasonError,
  pending,
  onReasonChange,
  onSubmit,
  onClose,
}: RejectReasonDialogProps) {
  const requester = requesterLabel(item);
  return (
    <Dialog
      isOpen={open}
      onClose={onClose}
      size="sm"
      ariaLabelledBy={`${idPrefix}-title`}
      blockBackdropClose
      header={
        <h2 id={`${idPrefix}-title`} className="text-base font-semibold text-charcoal">
          Reject request
        </h2>
      }
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="command" size="sm" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button
            variant="danger"
            size="sm"
            type="submit"
            form={`${idPrefix}-form`}
            loading={pending}
          >
            Confirm reject
          </Button>
        </div>
      }
    >
      <form id={`${idPrefix}-form`} onSubmit={onSubmit} className="px-6 py-4">
        <p className="mb-3 text-sm text-neutral-600">
          Rejecting <span className="font-medium text-charcoal">{itemTitle(item)}</span>. This
          will be returned to{' '}
          <span className="font-medium text-charcoal">
            {requester === UNKNOWN_REQUESTER ? 'the requester' : requester}
          </span>
          .
        </p>
        <Textarea
          id={reasonFieldId}
          label="Reason"
          required
          value={reason}
          onChange={(e) => onReasonChange(e.target.value)}
          rows={3}
          placeholder="Explain why this is being rejected…"
          error={reasonError ?? undefined}
          aria-invalid={reasonError ? true : undefined}
        />
      </form>
    </Dialog>
  );
}
