'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import Textarea from '@/components/ui/textarea';

interface ReasonDialogProps {
  title: string;
  message: string;
  confirmLabel: string;
  /** Danger = red confirm (cancel scope / failed); default gold. */
  tone?: 'danger' | 'primary';
  /** Optional second confirm action (e.g. "Accident?") — same required
   *  reason, different follow-through. */
  secondaryLabel?: string;
  onSecondary?: (reason: string) => void;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
}

const MIN_REASON = 3;

/** Confirm popup that requires a reason before a sensitive job action
 *  (cancel scope / reassign CCR / mark failed) goes through. Built on the
 *  shared `Modal`, which stacks above an already-open job dialog. */
export default function ReasonDialog({ title, message, confirmLabel, tone = 'primary', secondaryLabel, onSecondary, onConfirm, onCancel }: ReasonDialogProps) {
  const [reason, setReason] = useState('');
  const ready = reason.trim().length >= MIN_REASON;
  const secondary = secondaryLabel && onSecondary ? (
    <Button
      variant="warning"
      disabled={!ready}
      onClick={() => onSecondary(reason.trim())}
      title="Mark FAILED and replicate this job into Recoveries as an accident case"
    >
      {secondaryLabel}
    </Button>
  ) : undefined;

  return (
    <Modal
      open
      onClose={onCancel}
      size="sm"
      title={title}
      description={message}
      dirty={reason.trim().length > 0}
      footer={
        <ModalFooter
          primaryLabel={confirmLabel}
          primaryVariant={tone === 'danger' ? 'danger' : 'primary'}
          onPrimary={() => onConfirm(reason.trim())}
          disabled={!ready}
          primaryTitle={ready ? undefined : `Enter a reason (at least ${MIN_REASON} characters)`}
          secondary={secondary}
        />
      }
    >
      <Textarea
        id="reason-dialog-input"
        label="Reason"
        required
        rows={3}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="Why?"
      />
    </Modal>
  );
}
