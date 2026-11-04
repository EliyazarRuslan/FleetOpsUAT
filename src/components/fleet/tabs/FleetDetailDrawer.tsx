'use client';

import Link from 'next/link';
import Modal from '@/components/ui/modal';
import { modalTitle } from '@/components/ui/dialogClose';
import FleetDetailBody from './FleetDetailBody';
import { s, servicingBadge } from './fleetListing.helpers';
import type { FleetSaveFn, FleetVehicle } from './fleetListingTypes';

interface FleetDetailDrawerProps {
  vehicles: readonly FleetVehicle[];
  openId: string | null;
  onClose: () => void;
  handleSave: FleetSaveFn;
  canEdit: (field: string) => boolean;
}

/** "Model · Customer" under the drawer title. */
function subtitle(v: FleetVehicle): string {
  return [s(v.model), s(v.customerName)].filter(Boolean).join(' · ');
}

/** Context line plus the related-record link to the plate's full history. */
function headerDescription(v: FleetVehicle) {
  const plate = s(v.vehicleNumber);
  const context = subtitle(v);
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {context && <span>{context}</span>}
      {plate && (
        <Link
          href={`/vehicle-history?vehicle=${encodeURIComponent(plate)}`}
          className="interactive text-xs font-semibold text-[var(--color-primary-accessible)] underline-offset-2 hover:underline"
        >
          Vehicle history
        </Link>
      )}
    </span>
  );
}

/**
 * Fleet row detail as a right-hand drawer. Inline edits stage into the
 * listing's SaveBar (not this drawer), so closing never loses them.
 */
export default function FleetDetailDrawer({ vehicles, openId, onClose, handleSave, canEdit }: FleetDetailDrawerProps) {
  const v = openId ? vehicles.find((x) => x.id === openId) : undefined;
  return (
    <Modal
      open={Boolean(v)}
      onClose={onClose}
      variant="drawer"
      size="lg"
      padded={false}
      title={modalTitle('Vehicle details', v ? s(v.vehicleNumber) : null)}
      description={v ? headerDescription(v) : undefined}
    >
      {v && <FleetDetailBody v={v} svcBadge={servicingBadge(s(v.servicingOverdue))} handleSave={handleSave} canEdit={canEdit} />}
    </Modal>
  );
}
