'use client';

import { useState } from 'react';
import { RowActions, TruncCell } from '@/components/ui/table';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import ChainChip from '@/components/replacements/ChainChip';
import type { ChainSummary } from '@/lib/replacementChain';
import type { DetailingJob } from '../../_lib/types';
import { s } from '../../_lib/constants';
import { useRemoveReplacement } from '../../_lib/useRemoveReplacement';

interface ReplacementCellProps {
  job: DetailingJob;
  chain: ChainSummary | undefined;
  onSave: (id: string, key: string, value: string) => void;
  onAssign: () => void;
}

/** Assigned cover: plate + chain badge, model/location on one line each, and
 *  "Remove" behind ⋮ with a confirm (it releases the vehicle back to the pool). */
function AssignedReplacement({ job, chain }: Pick<ReplacementCellProps, 'job' | 'chain'>) {
  const plate = s(job.replacementVehicle);
  const source = s(job.vehicleNumber);
  const [confirming, setConfirming] = useState(false);
  const { canUnassign, removeAsync, isPending } = useRemoveReplacement(plate);
  const confirmRemove = async () => {
    try {
      await removeAsync();
      setConfirming(false);
    } catch {
      // toast already raised by the hook; keep the dialog open to retry
    }
  };
  return (
    <div className="flex items-start gap-2">
      <div className="min-w-0 leading-tight">
        <span className="flex items-center gap-1">
          <span className="whitespace-nowrap font-medium tabular-nums text-ink">{plate}</span>
          <ChainChip root={source} summary={chain} />
        </span>
        {s(job.replacementVehicleModel) && <TruncCell text={s(job.replacementVehicleModel)} className="max-w-[9rem] text-xs text-neutral-500" />}
        {s(job.rplVehLocation) && <TruncCell text={s(job.rplVehLocation)} className="max-w-[9rem] text-xs text-neutral-500" />}
      </div>
      <RowActions
        ariaLabel={`Replacement actions for ${source || 'job'}`}
        items={[{ label: canUnassign ? 'Remove replacement' : 'Remove replacement (not permitted)', onClick: () => setConfirming(true), disabled: !canUnassign, danger: true }]}
      />
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={confirmRemove}
        loading={isPending}
        variant="danger"
        title={`Remove ${plate} from ${source || 'this job'}?`}
        description={`${plate} is released back to Available and the job's replacement is cleared.`}
        confirmLabel="Remove replacement"
      />
    </div>
  );
}

/**
 * Repl. Vehicle cell on the desktop slot table. One visible action at most;
 * the rest of the replacement decision lives behind ⋮.
 */
export default function ReplacementCell({ job, chain, onSave, onAssign }: ReplacementCellProps) {
  const plate = s(job.vehicleNumber);
  const label = plate || 'job';
  if (s(job.replacementVehicle)) return <AssignedReplacement job={job} chain={chain} />;
  const undo = { label: 'Undo decision', onClick: () => onSave(job.id, 'replacementDecision', '') };
  if (job.replacementDecision === 'NONE') {
    return (
      <span className="inline-flex items-center gap-2">
        <span className="text-neutral-500">Not needed</span>
        <RowActions ariaLabel={`Replacement actions for ${label}`} items={[undo]} />
      </span>
    );
  }
  if (job.replacementDecision === 'NEEDED') {
    // Needed but no vehicle yet: "Pending" in the warning tone, Assign beside it.
    return (
      <span className="inline-flex items-center gap-2">
        <span className="cc-missing">Pending</span>
        <RowActions
          ariaLabel={`Replacement actions for ${label}`}
          primary={{ label: 'Assign', onClick: onAssign, disabled: !plate, tone: 'pastel' }}
          items={[undo]}
        />
      </span>
    );
  }
  return (
    <RowActions
      ariaLabel={`Replacement actions for ${label}`}
      primary={{ label: 'Needed', onClick: () => onSave(job.id, 'replacementDecision', 'NEEDED'), disabled: !plate }}
      items={[{ label: 'Not needed', onClick: () => onSave(job.id, 'replacementDecision', 'NONE'), disabled: !plate }]}
    />
  );
}
