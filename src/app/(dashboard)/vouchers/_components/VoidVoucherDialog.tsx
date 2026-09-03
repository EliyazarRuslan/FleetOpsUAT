'use client';

import Button from '@/components/ui/Button';
import Dialog from '@/components/ui/Dialog';
import Textarea from '@/components/ui/textarea';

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

export default function VoidVoucherDialog({
  target,
  reason,
  onReasonChange,
  pending,
  canVoid,
  onDismiss,
  onConfirm,
}: Props) {
  return (
    <Dialog
      isOpen={!!target}
      onClose={() => {
        if (pending) return;
        onDismiss();
      }}
      size="sm"
    >
      <div className="p-5 space-y-4">
        <div>
          <h3 className="text-base font-semibold text-charcoal">Void voucher {target?.ref}</h3>
          <p className="mt-1 text-sm text-neutral-500">Provide a reason for voiding this voucher.</p>
        </div>
        <Textarea
          id="void-reason"
          label="Reason"
          required
          value={reason}
          onChange={(e) => onReasonChange(e.target.value)}
          placeholder="Why is this voucher being voided?"
          rows={3}
        />
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onDismiss} disabled={pending}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            onClick={onConfirm}
            disabled={!reason.trim() || pending || !canVoid}
            title={canVoid ? undefined : 'Not permitted for your role'}
            loading={pending}
          >
            Void Voucher
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
