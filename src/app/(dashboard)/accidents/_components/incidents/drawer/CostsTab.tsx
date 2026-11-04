'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import EmptyState from '@/components/ui/EmptyState';
import { COST_TYPE_LABELS } from '@/lib/accidents/labels';
import type { CostLineDto } from '@/lib/accidents/web/types';
import { fmtMoney } from '@/lib/format/number';
import { incidentApi } from '../../../_lib/incidentApi';
import CostLineForm from './CostLineForm';
import CostLinesTable from './CostLinesTable';
import { CostTotals, LegacyLines } from './CostTotals';
import { costPatch } from './costModel';
import type { IncidentTabProps } from './tabTypes';
import { useTabWrite } from './useTabWrite';

type Editing = { line?: CostLineDto } | null;

function RemoveCostDialog({ line, loading, error, onClose, onConfirm }: { line: CostLineDto | null; loading: boolean; error: string | null; onClose: () => void; onConfirm: () => void }) {
  return (
    <ConfirmDialog
      open={line !== null}
      onClose={onClose}
      onConfirm={onConfirm}
      title="Remove this cost line?"
      description={line ? `${COST_TYPE_LABELS[line.costType]} · ${fmtMoney(line.amount)}. The removal is recorded in the case history.` : undefined}
      confirmLabel="Remove line"
      variant="danger"
      loading={loading}
    >
      {error && <p role="alert" className="text-sm text-[var(--status-danger-fg)]">{error}</p>}
    </ConfirmDialog>
  );
}

const NO_PERMISSION = 'Your role can view costs but not change them.';

/** Costs tab: cost lines (add / edit / remove), totals and legacy excess columns. */
export default function CostsTab({ detail, caseId, canDo, refresh }: IncidentTabProps) {
  const { lines, totals, legacy } = detail.costs;
  const canEdit = canDo('edit-costs');
  const write = useTabWrite(refresh);
  const [editing, setEditing] = useState<Editing>(null);
  const [removing, setRemoving] = useState<CostLineDto | null>(null);

  const openForm = (next: Editing) => { write.clearError(); setEditing(next); };

  const save = async (body: Record<string, string>) => {
    const line = editing?.line;
    const patch = line ? costPatch(line, body) : body;
    if (line && Object.keys(patch).length === 0) { setEditing(null); return; }
    const ok = await write.run('form', () => (line ? incidentApi.updateCost(caseId, line.id, patch) : incidentApi.addCost(caseId, body)));
    if (ok) setEditing(null);
  };

  const remove = async () => {
    if (!removing) return;
    const ok = await write.run(removing.id, () => incidentApi.deleteCost(caseId, removing.id));
    if (ok) setRemoving(null);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="section-title">Cost lines</h3>
        {canEdit
          ? <Button variant="primary" size="sm" onClick={() => openForm({})}>Add line</Button>
          : <p className="text-xs text-neutral-500">{NO_PERMISSION}</p>}
      </div>
      {write.error && !editing && <p role="alert" className="text-sm text-[var(--status-danger-fg)]">{write.error}</p>}
      {lines.length === 0
        ? <EmptyState compact title="No cost lines yet" description={canEdit ? 'Add repair, towing or excess amounts as they come in.' : undefined} />
        : <CostLinesTable lines={lines} busyId={write.busy} onEdit={canEdit ? (line) => openForm({ line }) : undefined} onRemove={canEdit ? (line) => { write.clearError(); setRemoving(line); } : undefined} />}
      <CostTotals totals={totals} />
      <LegacyLines lines={legacy} />
      {editing && (
        <CostLineForm line={editing.line} saving={write.busy === 'form'} serverError={write.error} onSubmit={save} onClose={() => setEditing(null)} />
      )}
      <RemoveCostDialog line={removing} loading={removing !== null && write.busy === removing.id} error={removing ? write.error : null} onClose={() => setRemoving(null)} onConfirm={remove} />
    </div>
  );
}
