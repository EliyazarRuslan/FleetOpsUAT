'use client';

import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { modalTitle } from '@/components/ui/dialogClose';

interface CloseIntakeDialogProps {
  open: boolean;
  pending: boolean;
  /** Plate of the intake being closed, shown in the title. */
  plate?: string | null;
  onClose: () => void;
  onConfirm: () => void;
}

/** Confirmation for closing an intake without routing it. */
export default function CloseIntakeDialog({ open, pending, plate, onClose, onConfirm }: CloseIntakeDialogProps) {
  return (
    <ConfirmDialog
      open={open}
      onClose={() => {
        if (!pending) onClose();
      }}
      onConfirm={onConfirm}
      title={modalTitle('Close intake', plate)}
      description="Close this intake without routing? It is marked closed and can't be edited afterwards."
      confirmLabel="Close intake"
      cancelLabel="Keep open"
      variant="danger"
      loading={pending}
    />
  );
}
