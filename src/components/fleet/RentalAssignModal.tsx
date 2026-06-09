'use client';

import { useState } from 'react';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';

interface RentalAssignModalProps {
  vehicleNumber: string;
  initialCustomer: string;
  isPending: boolean;
  onConfirm: (customer: string) => void;
  onClose: () => void;
}

/**
 * Assign an IDLE vehicle to a customer → adds it to the Rental backlog in
 * Command Center. Built on the accessible Dialog primitive.
 */
export default function RentalAssignModal({
  vehicleNumber,
  initialCustomer,
  isPending,
  onConfirm,
  onClose,
}: RentalAssignModalProps) {
  const [customer, setCustomer] = useState(initialCustomer);
  const canSubmit = customer.trim().length > 0 && !isPending;

  return (
    <Dialog
      isOpen
      onClose={onClose}
      variant="modal"
      size="sm"
      ariaLabel={`Rental — ${vehicleNumber}`}
      header={<h3 className="text-sm font-semibold text-charcoal">Rental — {vehicleNumber}</h3>}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="command" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={!canSubmit}
            loading={isPending}
            onClick={() => onConfirm(customer)}
            className="border-sky-300 bg-sky-50 text-sky-700 hover:bg-sky-100"
          >
            Assign &amp; Dispatch
          </Button>
        </div>
      }
    >
      <div className="px-6 py-4">
        <p className="text-xs text-neutral-500">
          Assign this vehicle to a customer. It is added to the Rental backlog in Command Center.
        </p>
        <label className="mt-3 block text-xs font-medium text-neutral-600">
          Customer
          <input
            type="text"
            value={customer}
            onChange={(e) => setCustomer(e.target.value)}
            placeholder="Enter customer name"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && canSubmit) onConfirm(customer);
            }}
            className="mt-1 block w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm focus:border-charcoal focus:outline-none"
          />
        </label>
      </div>
    </Dialog>
  );
}
