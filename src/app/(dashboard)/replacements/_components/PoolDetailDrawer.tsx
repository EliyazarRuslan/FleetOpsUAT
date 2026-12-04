'use client';

import Modal from '@/components/ui/modal';
import CaseHeader from '@/components/ui/case/CaseHeader';
import { modalTitle } from '@/components/ui/dialogClose';
import { VehicleStatusBadge } from '@/components/vehicle-availability/StatusPicker';
import { UNCATEGORISED } from '@/components/vehicle-availability/statusVocabulary';
import ExpandedDetail from './ExpandedDetail';
import { s, type PoolRowContext, type ReplacementVehicle } from './poolTypes';

/**
 * Pool vehicle detail as a right-hand drawer — opened from a table row or a
 * Board card. Always fully visible, unlike the old in-table expanded row.
 */
export default function PoolDetailDrawer({ vehicles, row }: { vehicles: readonly ReplacementVehicle[]; row: PoolRowContext }) {
  const { expandedId, onToggleExpanded, onSave, onSwap, canEdit, canAssign, chainFor, loadFor, onReleaseRoot } = row;
  const v = expandedId ? vehicles.find((x) => x.id === expandedId) : undefined;
  return (
    <Modal
      open={Boolean(v)}
      onClose={() => onToggleExpanded(null)}
      variant="drawer"
      size="lg"
      padded={false}
      title={modalTitle('View replacement vehicle', v?.vehicle)}
    >
      {v && (
        <>
          <div className="border-b border-[var(--color-warm-border)] px-4 py-4 sm:px-6">
            <CaseHeader
              eyebrow="Replacement pool"
              plate={v.vehicle}
              model={[s(v.makeModel), s(v.colour)].filter(Boolean).join(' · ') || null}
              status={<VehicleStatusBadge status={v.status} size="md" />}
              meta={<span className="text-xs text-neutral-600"><span className="text-neutral-500">Category</span> {s(v.category).trim() || UNCATEGORISED}</span>}
            />
          </div>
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
        </>
      )}
    </Modal>
  );
}
