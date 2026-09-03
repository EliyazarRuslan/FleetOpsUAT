'use client';

import Button from '@/components/ui/Button';
import Dialog from '@/components/ui/Dialog';

interface CloseIntakeDialogProps {
  open: boolean;
  pending: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

/** Confirmation for closing an intake without routing it. */
export default function CloseIntakeDialog({ open, pending, onClose, onConfirm }: CloseIntakeDialogProps) {
  return (
    <Dialog
      isOpen={open}
      onClose={() => {
        if (pending) return;
        onClose();
      }}
      size="sm"
    >
      <div className="p-5 space-y-4">
        <div>
          <h3 className="text-base font-semibold text-charcoal">Close intake</h3>
          <p className="mt-1 text-sm text-neutral-500">
            Close this intake without routing? This marks it CLOSED and it cannot be edited
            afterwards.
          </p>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Keep open
          </Button>
          <Button variant="destructive" onClick={onConfirm} loading={pending}>
            Close Intake
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
