'use client';

import { useId, useState } from 'react';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import { modalTitle } from '@/components/ui/dialogClose';
import LookupCombobox from '@/components/ui/form/LookupCombobox';
import SubmitHint from '@/components/ui/form/SubmitHint';

interface RentalAssignModalProps {
  vehicleNumber: string;
  initialCustomer: string;
  isPending: boolean;
  onConfirm: (customer: string) => void;
  onClose: () => void;
}

/**
 * Assign an IDLE vehicle to a customer → adds it to the Rental backlog in
 * Command Center. Customer search over fc_customers; a name not in the
 * master is still accepted (explicit "Use '…'" row), as before.
 */
export default function RentalAssignModal({ vehicleNumber, initialCustomer, isPending, onConfirm, onClose }: RentalAssignModalProps) {
  const id = useId();
  const [customer, setCustomer] = useState(initialCustomer);
  const missing = customer.trim() ? [] : ['Customer'];
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={modalTitle('Open rental', vehicleNumber)}
      description="The vehicle is added to the Rental backlog in Command Center."
      dirty={customer !== initialCustomer && !isPending}
      footer={
        <ModalFooter
          hint={<SubmitHint id={`${id}-missing`} missing={missing} />}
          primaryLabel="Assign and dispatch"
          onPrimary={() => onConfirm(customer.trim())}
          loading={isPending}
          disabled={missing.length > 0}
          primaryDescribedBy={missing.length ? `${id}-missing` : undefined}
        />
      }
    >
      <LookupCombobox
        id={`${id}-customer`}
        kind="customer"
        label="Customer"
        required
        value={customer}
        onChange={(v) => setCustomer(v)}
        allowFreeText
        placeholder="Search customer name or code"
      />
    </Modal>
  );
}
