'use client';

import Dialog from '@/components/ui/Dialog';
import FleetDetailBody, { FleetDetailHeader } from './FleetDetailBody';
import { s, servicingBadge } from './fleetListing.helpers';
import type { FleetSaveFn, FleetVehicle } from './fleetListingTypes';

interface FleetDetailDrawerProps {
  vehicles: readonly FleetVehicle[];
  openId: string | null;
  onClose: () => void;
  handleSave: FleetSaveFn;
  canEdit: (field: string) => boolean;
}

/**
 * Fleet row detail as a right-hand drawer. It used to open as a row inside the
 * horizontally scrolling table, so wide screens had to scroll sideways to read it.
 */
export default function FleetDetailDrawer({ vehicles, openId, onClose, handleSave, canEdit }: FleetDetailDrawerProps) {
  const v = openId ? vehicles.find((x) => x.id === openId) : undefined;
  return (
    <Dialog
      isOpen={Boolean(v)}
      onClose={onClose}
      variant="drawer-right"
      className="sm:max-w-2xl"
      ariaLabel={v ? `${s(v.vehicleNumber)} details` : 'Vehicle details'}
      header={v ? <FleetDetailHeader v={v} /> : null}
    >
      {v && <FleetDetailBody v={v} svcBadge={servicingBadge(s(v.servicingOverdue))} handleSave={handleSave} canEdit={canEdit} />}
    </Dialog>
  );
}
