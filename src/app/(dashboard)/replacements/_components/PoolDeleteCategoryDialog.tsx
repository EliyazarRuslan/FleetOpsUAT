'use client';

import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { UNCATEGORISED } from '@/components/vehicle-availability/statusVocabulary';

export interface PendingCategoryDelete {
  name: string;
  count: number;
}

interface PoolDeleteCategoryDialogProps {
  pending: PendingCategoryDelete | null;
  onClose: () => void;
  onConfirm: (name: string) => void;
}

/** Category pending delete confirmation — ConfirmDialog replaces window.confirm. */
export default function PoolDeleteCategoryDialog({ pending, onClose, onConfirm }: PoolDeleteCategoryDialogProps) {
  return (
    <ConfirmDialog
      open={pending !== null}
      onClose={onClose}
      onConfirm={() => {
        if (!pending) return;
        onConfirm(pending.name);
        onClose();
      }}
      title={`Delete category "${pending?.name ?? ''}"?`}
      description={
        (pending?.count ?? 0) > 0
          ? `Its ${pending?.count} vehicle${pending?.count === 1 ? '' : 's'} will move to ${UNCATEGORISED}.`
          : 'The category is empty.'
      }
      confirmLabel="Delete"
      variant="danger"
    />
  );
}
