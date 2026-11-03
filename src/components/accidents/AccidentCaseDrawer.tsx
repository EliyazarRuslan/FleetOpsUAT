'use client';

import Dialog from '@/components/ui/Dialog';
import CaseHeader from '@/components/ui/case/CaseHeader';
import StatusBadge from '@/components/ui/StatusBadge';
import { usePeopleDirectory } from '@/hooks/usePeopleDirectory';
import { claimTypeLabel, claimTypeTone, registerOfSection, sectionMeta } from '@/lib/accidentCases';
import AccidentRowDetail from './AccidentRowDetail';
import { sectionLabel } from './accidentLabels';
import { useAccidentEdits, type AccidentPatch } from './useAccidentEdits';
import { useAccidentLifecycle, type AccidentActionRunner } from './useAccidentLifecycle';
import type { AccidentRow } from './types';

interface AccidentCaseDrawerProps {
  /** The open case; null keeps the drawer closed. */
  row: AccidentRow | null;
  onClose: () => void;
  onPatch: AccidentPatch;
  onAction?: AccidentActionRunner;
  canEdit: (field: string) => boolean;
  canDo: (action: string) => boolean;
}

function HeaderMeta({ row, cceName }: { row: AccidentRow; cceName: string }) {
  const claim = row.claimType?.trim();
  return (
    <>
      {claim && <StatusBadge tone={claimTypeTone(claim)} size="sm">{claimTypeLabel(claim)}</StatusBadge>}
      {row.isOverdue && <StatusBadge tone="danger" size="sm">Overdue</StatusBadge>}
      {cceName && <span className="text-xs text-neutral-600">CCE: {cceName}</span>}
    </>
  );
}

function OpenDrawer({ row, onClose, onPatch, onAction, canEdit, canDo }: AccidentCaseDrawerProps & { row: AccidentRow }) {
  const { name } = usePeopleDirectory();
  const edits = useAccidentEdits(row, onPatch);
  const lifecycle = useAccidentLifecycle(row, onAction, canDo);
  const section = row.section ?? 'Active Backlog';
  const meta = sectionMeta(registerOfSection(section), section);
  const close = () => { edits.cancelAll(); onClose(); };
  return (
    <Dialog
      isOpen
      onClose={close}
      dirty={edits.dirty}
      variant="drawer-right"
      className="sm:max-w-3xl"
      ariaLabel={`Accident case ${row.vehicleNo}`}
      header={
        <CaseHeader
          eyebrow="Accident case"
          plate={row.vehicleNo}
          model={row.vehicleModel?.trim() !== row.vehicleNo ? row.vehicleModel : null}
          status={<StatusBadge tone={meta?.tone ?? 'neutral'} size="sm">{sectionLabel(section)}</StatusBadge>}
          meta={<HeaderMeta row={row} cceName={row.cce ? name(row.cce) : ''} />}
          primaryAction={lifecycle.primary}
          menu={lifecycle.menu}
        />
      }
    >
      <AccidentRowDetail row={row} edits={edits} ctx={{ canEdit, personName: name }} actionError={lifecycle.error} />
    </Dialog>
  );
}

/**
 * Accident case as a right-side drawer — the same CaseDetail layout as the
 * recovery case drawer. Closing with unsaved edits asks first.
 */
export default function AccidentCaseDrawer(props: AccidentCaseDrawerProps) {
  if (!props.row) return null;
  // Keyed per case so drafts and action errors never carry over to another case.
  return <OpenDrawer key={props.row.id} {...props} row={props.row} />;
}
