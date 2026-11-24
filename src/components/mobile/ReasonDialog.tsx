'use client';

import { useState } from 'react';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import Textarea from '@/components/ui/textarea';

interface ReasonDialogProps {
  isOpen: boolean;
  title: string;
  confirmLabel: string;
  /** Require a non-empty reason before confirm is enabled. */
  requireReason?: boolean;
  placeholder?: string;
  submitting?: boolean;
  /** Why the last confirm failed — shown under the reason; the sheet stays open. */
  error?: string;
  onConfirm: (reason: string) => void;
  onClose: () => void;
}

/**
 * Generic reason-capture sheet — used by voucher void and customer-charge
 * waive / dispute. Mirrors the native ReasonDialog.
 */
export default function ReasonDialog({
  isOpen,
  title,
  confirmLabel,
  requireReason = false,
  placeholder = 'Add a reason…',
  submitting = false,
  error = '',
  onConfirm,
  onClose,
}: ReasonDialogProps) {
  // Starts empty. Parents render this with `key={isOpen}` so it remounts on
  // each open/close — fresh empty reason without syncing state from `isOpen`.
  const [reason, setReason] = useState('');

  const canConfirm = (!requireReason || reason.trim().length > 0) && !submitting;

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      variant="sheet-bottom"
      ariaLabel={title}
      header={<h2 className="crm-heading">{title}</h2>}
      footer={
        <div className="flex gap-2">
          <Button variant="command" className="flex-1" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            className="flex-1"
            loading={submitting}
            disabled={!canConfirm}
            onClick={() => onConfirm(reason.trim())}
          >
            {confirmLabel}
          </Button>
        </div>
      }
    >
      <div className="px-6 py-4">
        <Textarea
          label="Reason"
          rows={4}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={placeholder}
          required={requireReason}
        />
        {error && (
          <p role="alert" className="mt-3 rounded-md border border-[var(--color-danger)]/40 bg-[var(--status-danger-bg)] px-3 py-2 text-mobile-support text-[var(--color-danger)]">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
