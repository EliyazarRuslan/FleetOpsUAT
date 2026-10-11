'use client';

import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import Textarea from '@/components/ui/textarea';
import { notPermitted } from './types';

interface RejectQuotationDialogProps {
  isOpen: boolean;
  reason: string;
  onReasonChange: (value: string) => void;
  onClose: () => void;
  onConfirm: () => void;
  canReject: boolean;
}

/** Reason-required confirmation before rejecting a quotation. */
export default function RejectQuotationDialog({ isOpen, reason, onReasonChange, onClose, onConfirm, canReject }: RejectQuotationDialogProps) {
  return (
    <Dialog isOpen={isOpen} onClose={onClose} size="sm">
      <div className="p-5 space-y-4">
        <div>
          <h3 className="text-base font-semibold text-charcoal">Reject quotation</h3>
          <p className="mt-1 text-sm text-neutral-500">Please provide a reason for rejecting this quotation.</p>
        </div>
        <Textarea
          id="reject-reason"
          label="Reason"
          required
          value={reason}
          onChange={(e) => onReasonChange(e.target.value)}
          placeholder="Why is this quotation being rejected?"
          rows={3}
        />
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button
            variant="destructive"
            onClick={onConfirm}
            disabled={!reason.trim() || !canReject}
            title={notPermitted(canReject)}
          >
            Reject
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
