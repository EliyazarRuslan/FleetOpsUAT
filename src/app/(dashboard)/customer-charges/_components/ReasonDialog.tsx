'use client';

import { useState } from 'react';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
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
    <Dialog isOpen={open} onClose={onClose} size="sm">
      <div className="p-5 space-y-4">
        <div>
          <h3 className="text-base font-semibold text-charcoal">{title}</h3>
          <p className="mt-1 text-sm text-neutral-500">{description}</p>
        </div>
        <Textarea
          id="reason-dialog-input"
          label={label}
          required
          rows={3}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={placeholder}
        />
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button
            variant={destructive ? 'destructive' : 'primary'}
            onClick={submit}
            disabled={!reason.trim()}
            loading={pending}
          >
            {submitLabel}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
