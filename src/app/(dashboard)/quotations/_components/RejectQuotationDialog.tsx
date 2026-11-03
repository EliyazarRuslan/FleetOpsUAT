'use client';

import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import { modalTitle } from '@/components/ui/dialogClose';
import Textarea from '@/components/ui/textarea';
import { notPermitted } from './types';

interface RejectQuotationDialogProps {
  isOpen: boolean;
  /** Shown in the title, e.g. "Reject quotation · QT-20261012-0001". */
  quotationRef?: string | null;
  reason: string;
  onReasonChange: (value: string) => void;
  onClose: () => void;
  onConfirm: () => void;
  canReject: boolean;
}

/** Reason-required confirmation before rejecting a quotation. */
export default function RejectQuotationDialog({ isOpen, quotationRef, reason, onReasonChange, onClose, onConfirm, canReject }: RejectQuotationDialogProps) {
  const missing = !reason.trim();
  return (
    <Modal
      open={isOpen}
      onClose={onClose}
      size="sm"
      dirty={!missing}
      title={modalTitle('Reject quotation', quotationRef)}
      description="The reason is saved with the quotation."
      footer={
        <ModalFooter
          primaryLabel="Reject quotation"
          primaryVariant="danger"
          onPrimary={onConfirm}
          disabled={missing || !canReject}
          primaryTitle={notPermitted(canReject) ?? (missing ? 'Enter a reason first' : undefined)}
        />
      }
    >
      <Textarea
        id="reject-reason"
        label="Reason"
        required
        value={reason}
        onChange={(e) => onReasonChange(e.target.value)}
        placeholder="Why is this quotation being rejected?"
        rows={3}
      />
    </Modal>
  );
}
