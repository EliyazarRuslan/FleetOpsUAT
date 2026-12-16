'use client';

import { DISABLED_CONTROL } from '@/components/ui/controlStates';
import { useState } from 'react';
import AssignReplacementModal from '@/app/(dashboard)/command-center/_components/AssignReplacementModal';
import RemoveReplacementButton from '@/app/(dashboard)/command-center/_components/RemoveReplacementButton';
import type { SourceJob } from '../_lib/types';

interface CaseReplacementControlsProps {
  job: SourceJob;
  /** Breakdown case this belongs to — stamped on replacement chain hops. */
  caseId: string;
  /** Refresh the case list once a decision or assignment lands. */
  onSaved: () => void;
}

/**
 * Yes/No replacement decision plus the assign / remove controls for a case's
 * source job. The board's job detail panel shows the decision read-only (the
 * planner keeps these controls on the slot row), so on Recoveries they live
 * beside the case's own actions.
 */
export default function CaseReplacementControls({ job, caseId, onSaved }: CaseReplacementControlsProps) {
  const [showAssign, setShowAssign] = useState(false);
  const plate = job.vehicleNumber?.trim() ?? '';

  // Yes/No/undo writes the decision onto the SOURCE detailing job — same
  // endpoint and contract as the planner's Replacement field.
  async function saveDecision(value: '' | 'NEEDED' | 'NONE') {
    try {
      const res = await fetch('/api/detailing', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: job.id, replacementDecision: value }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error((d as { error?: string }).error || `HTTP ${res.status}`);
      }
      onSaved();
    } catch (err) {
      console.error('[recoveries] replacement decision save failed:', err);
      window.alert(err instanceof Error ? err.message : 'Save failed');
    }
  }

  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="label-th">Replacement</span>
      {job.replacementVehicle?.trim() ? (
        <>
          <span className="text-xs font-semibold text-ink">{job.replacementVehicle.trim()}</span>
          <RemoveReplacementButton replacementVehicle={job.replacementVehicle.trim()} sourceVehicleNumber={plate} />
        </>
      ) : job.replacementDecision === 'NONE' ? (
        <>
          <span className="rounded-sm bg-neutral-100 px-2 py-0.5 text-xs font-semibold text-neutral-500">No</span>
          <button
            type="button"
            onClick={() => void saveDecision('')}
            className="interactive text-xs font-semibold text-neutral-400 underline-offset-2 hover:text-ink hover:underline"
            aria-label={`Undo no-replacement decision for ${plate || 'job'}`}
          >
            undo
          </button>
        </>
      ) : job.replacementDecision === 'NEEDED' ? (
        <>
          <button
            type="button"
            onClick={() => setShowAssign(true)}
            disabled={plate === ''}
            className={`interactive inline-flex h-6 items-center gap-1 rounded-md bg-[var(--color-primary)] px-2 text-xs font-bold text-black hover:bg-[var(--color-primary-dark)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/40 ${DISABLED_CONTROL}`}
            title="Assign replacement vehicle"
            aria-label={`Assign replacement vehicle for ${plate || 'job'}`}
          >
            <svg className="size-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
            </svg>
            Assign
          </button>
          <button
            type="button"
            onClick={() => void saveDecision('')}
            className="interactive text-xs font-semibold text-neutral-400 underline-offset-2 hover:text-ink hover:underline"
            aria-label={`Undo replacement-needed decision for ${plate || 'job'}`}
          >
            undo
          </button>
        </>
      ) : (
        <span className="inline-flex overflow-hidden rounded-md border border-neutral-200">
          <button
            type="button"
            onClick={() => void saveDecision('NEEDED')}
            disabled={plate === ''}
            className="interactive inline-flex h-6 items-center px-2.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 disabled:cursor-not-allowed disabled:text-disabled-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-primary)]/40"
            title="Replacement vehicle needed"
            aria-label={`Replacement needed for ${plate || 'job'}`}
          >
            Yes
          </button>
          <button
            type="button"
            onClick={() => void saveDecision('NONE')}
            disabled={plate === ''}
            className="interactive inline-flex h-6 items-center border-l border-neutral-200 px-2.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 disabled:cursor-not-allowed disabled:text-disabled-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ink"
            title="No replacement needed"
            aria-label={`No replacement needed for ${plate || 'job'}`}
          >
            No
          </button>
        </span>
      )}

      {/* Pick-a-plate modal — same component as the planner; the case id pins
          the chain hop to this breakdown and defaults the reason. */}
      {showAssign && (
        <AssignReplacementModal
          sourceVehicleNumber={plate}
          detailingJobId={job.id}
          breakdownCaseId={caseId}
          defaultReason="BREAKDOWN"
          onClose={() => {
            setShowAssign(false);
            onSaved();
          }}
        />
      )}
    </span>
  );
}
