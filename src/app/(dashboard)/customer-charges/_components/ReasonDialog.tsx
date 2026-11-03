'use client';

import { useState } from 'react';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import Textarea from '@/components/ui/textarea';

interface ReasonDialogProps {
  open: boolean;
  title: string;
  description: string;
  label?: string;
  placeholder?: string;
  submitLabel: string;
  destructive?: boolean;
  pending?: boolean;
  onClose: () => void;
  onSubmit: (reason: string) => void;
}

/**
 * Generic reason-collecting dialog used for Waive and Dispute actions.
 * Resets its internal text state every time the dialog (re-)opens.
 */
export default function ReasonDialog({
  open,
  title,
  description,
  label = 'Reason',
  placeholder = 'Provide a reason...',
  submitLabel,
  destructive,
  pending,
  onClose,
  onSubmit,
}: ReasonDialogProps) {
  const [reason, setReason] = useState('');
  const [lastOpen, setLastOpen] = useState(false);

  // Reset on open transition without useEffect — render-time sync is safe
  // because the local state is fully derived from `open` parity.
  if (open && !lastOpen) {
    setLastOpen(true);
    setReason('');
  }
  if (!open && lastOpen) {
    setLastOpen(false);
  }

  const submit = () => {
    const trimmed = reason.trim();
    if (!trimmed) return;
    onSubmit(trimmed);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      title={title}
      description={description}
      dirty={reason.trim().length > 0 && !pending}
      footer={
        <ModalFooter
          primaryLabel={submitLabel}
          primaryVariant={destructive ? 'danger' : 'primary'}
          onPrimary={submit}
          disabled={!reason.trim()}
          loading={pending}
        />
      }
    >
      <Textarea
        id="reason-dialog-input"
        label={label}
        required
        rows={3}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder={placeholder}
      />
    </Modal>
  );
}
