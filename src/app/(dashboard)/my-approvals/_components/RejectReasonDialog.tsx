'use client';

import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import { modalTitle } from '@/components/ui/dialogClose';
import Textarea from '@/components/ui/textarea';
import { UNKNOWN_REQUESTER, itemTitle, requesterLabel } from './approvalCard.helpers';
import type { PendingItem } from './ApprovalQueueCard';

interface RejectReasonDialogProps {
  item: PendingItem;
  open: boolean;
  /** Shared id prefix (from `useId`) for the form and reason field. */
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
  const formId = `${idPrefix}-form`;
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      title={modalTitle('Reject request', itemTitle(item))}
      dirty={reason.trim() !== '' && !pending}
      footer={
        <ModalFooter
          primaryLabel="Confirm reject"
          primaryVariant="danger"
          form={formId}
          loading={pending}
        />
      }
    >
      <form id={formId} onSubmit={onSubmit}>
        <p className="mb-3 text-sm text-neutral-600">
          This will be returned to{' '}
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
    </Modal>
  );
}
