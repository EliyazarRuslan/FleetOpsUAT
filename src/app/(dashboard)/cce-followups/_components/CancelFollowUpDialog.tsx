'use client';

import ConfirmDialog from '@/components/ui/ConfirmDialog';

interface Props {
  open: boolean;
  pending: boolean;
  /** Customer code (or other reference) shown in the title. */
  label?: string | null;
  /** Called by "Keep open" and by backdrop/escape (when not pending). */
  onDismiss: () => void;
  /** Receives the optional, trimmed reason. */
  onConfirm: (reason: string) => void;
}

export default function CancelFollowUpDialog({ open, pending, label, onDismiss, onConfirm }: Props) {
  return (
    <ConfirmDialog
      open={open}
      onClose={() => {
        if (!pending) onDismiss();
      }}
      onConfirm={({ reason }) => onConfirm(reason)}
      title={label ? `Cancel follow-up · ${label}` : 'Cancel follow-up'}
      description="The reason, if given, is added to the start of the notes."
      confirmLabel="Cancel follow-up"
      cancelLabel="Keep open"
      variant="danger"
      loading={pending}
      reason={{ label: 'Reason', placeholder: 'Optional reason', required: false }}
    />
  );
}
