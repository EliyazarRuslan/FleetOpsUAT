'use client';

import { useState } from 'react';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import DispatchModal from './DispatchModal';
import RecoveryTypeModal from './RecoveryTypeModal';
import VehicleReturnModal from './VehicleReturnModal';
import RentalAssignModal from './RentalAssignModal';
import AssignRegisterModal from './AssignRegisterModal';
import DispatchTriggers, { type ActiveModal } from './DispatchTriggers';
import { useDispatchMutations } from './useDispatchMutations';

interface Props {
  vehicleNumber: string;
  vehicleModel?: string;
  customerName?: string;
  cceOwner?: string;
  /**
   * 'fleet' (default): Recovery + Non-Recovery dispatch for customer-assigned vehicles.
   * 'idle': Rental only — IDLE vehicles not yet assigned to a customer.
   */
  mode?: 'fleet' | 'idle';
}

/** Fleet Listing row actions: one transient modal at a time, writes via useDispatchMutations. */
export default function DispatchCell({ vehicleNumber, vehicleModel, customerName, cceOwner, mode = 'fleet' }: Props) {
  const [active, setActive] = useState<ActiveModal>(null);
  const { canDo } = useModulePermissions('fleet-listing');
  const close = () => setActive(null);
  const m = useDispatchMutations({ vehicleNumber, vehicleModel, customerName, cceOwner }, close);

  const initialRentalCustomer =
    customerName && customerName.toUpperCase() !== 'IDLE' ? customerName : '';

  return (
    <>
      <DispatchTriggers
        vehicleNumber={vehicleNumber}
        mode={mode}
        pending={m.pending}
        canReturn={canDo('vehicle-return')}
        onOpen={setActive}
      />

      {active === 'detailing' && (
        <DispatchModal
          vehicleNumber={vehicleNumber}
          onClose={close}
          onSelect={(urgency) => { close(); m.detailing.mutate(urgency); }}
        />
      )}
      {active === 'recovery' && (
        <RecoveryTypeModal
          vehicleNumber={vehicleNumber}
          onClose={close}
          onSelect={(incidentType) => { close(); m.breakdown.mutate(incidentType); }}
        />
      )}
      {active === 'return' && (
        <VehicleReturnModal
          vehicleNumber={vehicleNumber}
          customerName={customerName}
          isPending={m.vehicleReturn.isPending}
          onConfirm={(date) => m.vehicleReturn.mutate(date)}
          onClose={close}
        />
      )}
      {active === 'register' && (
        <AssignRegisterModal
          vehicleNumber={vehicleNumber}
          isPending={m.register.isPending}
          onConfirm={(input) => m.register.mutate(input)}
          onClose={close}
        />
      )}
      {active === 'rental' && (
        <RentalAssignModal
          vehicleNumber={vehicleNumber}
          initialCustomer={initialRentalCustomer}
          isPending={m.rental.isPending}
          onConfirm={(customer) => { close(); m.rental.mutate(customer); }}
          onClose={close}
        />
      )}
    </>
  );
}
