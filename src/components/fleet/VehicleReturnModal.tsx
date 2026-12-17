'use client';

import { useState } from 'react';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { fmtDate } from '@/lib/format/date';
import { todaySg } from '@/lib/sgTime';

interface VehicleReturnModalProps {
  vehicleNumber: string;
  customerName?: string;
  isPending: boolean;
  onConfirm: (returnDate: string) => void;
  onClose: () => void;
}

/**
 * Vehicle Return confirmation: names the vehicle and what happens — a
 * VEHICLE_RETURNED movement is logged and the customer becomes IDLE, moving
 * the vehicle to the Idle vehicle list — with the return date to record.
 */
export default function VehicleReturnModal({
  vehicleNumber,
  customerName,
  isPending,
  onConfirm,
  onClose,
}: VehicleReturnModalProps) {
  const [returnDate, setReturnDate] = useState(todaySg);
  const from = customerName?.trim() ? ` from ${customerName.trim()}` : '';
  const on = returnDate ? ` on ${fmtDate(returnDate)}` : '';

  return (
    <ConfirmDialog
      open
      onClose={onClose}
      onConfirm={() => { if (returnDate) onConfirm(returnDate); }}
      variant="warning"
      title={`Return ${vehicleNumber}?`}
      description={`${vehicleNumber} will be marked returned${from}${on}. Its customer becomes IDLE, so it leaves the fleet listing for the Idle vehicle list and the return is logged in movement history.`}
      confirmLabel="Return vehicle"
      loading={isPending}
    >
      <label className="block text-sm font-medium text-ink">
        Return date
        <input
          type="date"
          value={returnDate}
          onChange={(e) => setReturnDate(e.target.value)}
          // flat-allow: input
          className="mt-1 block w-full rounded-md border border-neutral-200 px-3 py-2 text-sm focus:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        />
      </label>
    </ConfirmDialog>
  );
}
