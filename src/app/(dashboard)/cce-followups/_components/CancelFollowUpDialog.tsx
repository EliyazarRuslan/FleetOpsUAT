'use client';

import Button from '@/components/ui/Button';
import Dialog from '@/components/ui/Dialog';
import Textarea from '@/components/ui/textarea';

interface Props {
  open: boolean;
  reason: string;
  onReasonChange: (value: string) => void;
  pending: boolean;
  /** Clears target + reason. Called by "Keep open" and by backdrop/escape (when not pending). */
  onDismiss: () => void;
  onConfirm: () => void;
}

export default function CancelFollowUpDialog({
  open,
  reason,
  onReasonChange,
  pending,
  onDismiss,
  onConfirm,
}: Props) {
  return (
    <Dialog
      isOpen={open}
      onClose={() => {
        if (pending) return;
        onDismiss();
      }}
      size="sm"
    >
      <div className="p-5 space-y-4">
        <div>
          <h3 className="text-base font-semibold text-charcoal">Cancel follow-up</h3>
          <p className="mt-1 text-sm text-neutral-500">
            Optionally provide a reason. This will be prepended to the notes.
          </p>
        </div>
        <Textarea
          id="cancel-reason"
          label="Reason"
          value={reason}
          onChange={(e) => onReasonChange(e.target.value)}
          placeholder="Optional reason"
          rows={3}
        />
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onDismiss} disabled={pending}>
            Keep open
          </Button>
          <Button variant="destructive" onClick={onConfirm} loading={pending}>
            Cancel Follow-up
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
