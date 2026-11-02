'use client';

import { useState } from 'react';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import { todaySg } from '@/lib/sgTime';

interface VehicleReturnModalProps {
  vehicleNumber: string;
  customerName?: string;
  isPending: boolean;
  onConfirm: (returnDate: string) => void;
  onClose: () => void;
}

/**
 * Vehicle Return confirmation. Marks the vehicle returned on a chosen date,
 * moving its customer to IDLE. Built on the accessible Dialog primitive
 * (focus trap, Escape, backdrop, role=dialog).
 */
export default function VehicleReturnModal({
  vehicleNumber,
  customerName,
  isPending,
  onConfirm,
  onClose,
}: VehicleReturnModalProps) {
  const [returnDate, setReturnDate] = useState(todaySg);

  return (
    <Dialog
      isOpen
      onClose={onClose}
      variant="modal"
      size="sm"
      ariaLabel={`Return ${vehicleNumber}`}
      header={<h3 className="text-sm font-semibold text-ink">Vehicle Return — {vehicleNumber}</h3>}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="command" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={!returnDate || isPending}
            loading={isPending}
            onClick={() => onConfirm(returnDate)}
            className="border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-fg)] hover:bg-[var(--status-success-border)]"
          >
            Confirm Return
          </Button>
        </div>
      }
    >
      <div className="px-6 py-4">
        <p className="text-xs text-neutral-500">
          {customerName ? `Returning from ${customerName}. ` : ''}Customer will be set to IDLE.
        </p>
        <label className="mt-3 block text-xs font-medium text-neutral-600">
          Return date
          <input
            type="date"
            value={returnDate}
            onChange={(e) => setReturnDate(e.target.value)}
            className="mt-1 block w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm focus:border-ink focus:outline-none"
          />
        </label>
      </div>
    </Dialog>
  );
}
