'use client';

import Dialog from '@/components/ui/Dialog';
import ExpandedDetail, { ExpandedDetailHeader } from './ExpandedDetail';
import type { PoolRowContext, ReplacementVehicle } from './poolTypes';

/**
 * Row detail for the Replacement Pool as a right-hand drawer. It used to open
 * as a full-width row inside the horizontally scrolling table, which cut
 * labels off and pushed Release off-screen; the drawer is always fully visible.
 */
export default function PoolDetailDrawer({ vehicles, row }: { vehicles: readonly ReplacementVehicle[]; row: PoolRowContext }) {
  const { expandedId, onToggleExpanded, onSave, onSwap, canEdit, canAssign, chainFor, loadFor, onReleaseRoot } = row;
  const v = expandedId ? vehicles.find((x) => x.id === expandedId) : undefined;
  return (
    <Dialog
      isOpen={Boolean(v)}
      onClose={() => onToggleExpanded(null)}
      variant="drawer-right"
      className="sm:max-w-2xl"
      ariaLabel={v ? `${v.vehicle} details` : 'Vehicle details'}
      header={v ? <ExpandedDetailHeader v={v} /> : null}
    >
      {v && (
        <ExpandedDetail
          v={v}
          onSave={onSave}
          onSwap={onSwap}
          canEdit={canEdit}
          canAssign={canAssign}
          chainSummary={chainFor(v.replacementFor)}
          load={loadFor(v.vehicle)}
          onReleaseRoot={onReleaseRoot}
        />
      )}
    </Dialog>
  );
}
