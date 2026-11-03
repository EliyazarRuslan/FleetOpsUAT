'use client';

import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import Textarea from '@/components/ui/textarea';
import SubmitHint from '@/components/ui/form/SubmitHint';
import { missingFields } from '@/components/ui/form/missingFields';

export interface VoidTarget {
  id: string;
  ref: string;
}

interface Props {
  target: VoidTarget | null;
  reason: string;
  onReasonChange: (value: string) => void;
  pending: boolean;
  canVoid: boolean;
  /** Clears target + reason. Called by Cancel and by backdrop/escape (when not pending). */
  onDismiss: () => void;
  onConfirm: () => void;
}

const HINT_ID = 'void-voucher-missing';

export default function VoidVoucherDialog({ target, reason, onReasonChange, pending, canVoid, onDismiss, onConfirm }: Props) {
  const missing = missingFields([{ label: 'Reason', value: reason }]);
  return (
    <Modal
      open={!!target}
      onClose={() => {
        if (!pending) onDismiss();
      }}
      title={target ? `Void voucher · ${target.ref}` : 'Void voucher'}
      description="Voided vouchers can't be redeemed."
      size="sm"
      dirty={reason.trim() !== '' && !pending}
      footer={
        <ModalFooter
          primaryLabel="Void voucher"
          primaryVariant="danger"
          onPrimary={onConfirm}
          loading={pending}
          disabled={missing.length > 0 || !canVoid}
          primaryTitle={canVoid ? undefined : 'Not permitted for your role'}
          primaryDescribedBy={HINT_ID}
          hint={<SubmitHint id={HINT_ID} missing={missing} />}
        />
      }
    >
      <Textarea
        id="void-reason"
        label="Reason"
        required
        value={reason}
        onChange={(e) => onReasonChange(e.target.value)}
        placeholder="Why is this voucher being voided?"
        rows={3}
      />
    </Modal>
  );
}
