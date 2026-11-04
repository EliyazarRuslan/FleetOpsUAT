'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { cn } from '@/lib/utils';
import { ACCIDENT_STATUSES, STATUS_LABELS, type AccidentStatus } from '@/lib/accidents/vocabulary';
import { incidentApi } from '../../../_lib/incidentApi';
import { pipelineMoves, type PipelineMove } from './caseModel';
import { useTabWrite } from './useTabWrite';

interface Props {
  caseId: string;
  status: AccidentStatus;
  canMove: boolean;
  refresh: () => Promise<void>;
}

function Steps({ status }: { status: AccidentStatus }) {
  const at = ACCIDENT_STATUSES.indexOf(status);
  return (
    <ol aria-label="Case status" className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
      {ACCIDENT_STATUSES.map((s, i) => (
        <li
          key={s}
          aria-current={s === status ? 'step' : undefined}
          className={cn(
            'rounded-sm border px-2 py-1.5 text-center text-xs font-semibold',
            s === status && 'border-inverse bg-inverse text-on-inverse',
            s !== status && i < at && 'border-[var(--color-warm-border)] bg-[var(--color-cream)] text-neutral-700',
            s !== status && i > at && 'border-dashed border-[var(--color-warm-border)] text-neutral-600',
          )}
        >
          {STATUS_LABELS[s]}
        </li>
      ))}
    </ol>
  );
}

/**
 * The status pipeline: where the case is, and the moves the server allows
 * from here (accidents:set-status). A move asks for an optional note; the
 * server re-checks the transition and keeps the register group in step.
 */
export default function StatusPipeline({ caseId, status, canMove, refresh }: Props) {
  const [move, setMove] = useState<PipelineMove | null>(null);
  const write = useTabWrite(refresh);
  const moves = pipelineMoves(status);

  const confirm = async ({ reason }: { reason: string }) => {
    if (!move) return;
    const ok = await write.run(move.to, () => incidentApi.setStatus(caseId, move.to, reason || undefined));
    if (ok) setMove(null);
  };

  return (
    <section aria-labelledby="pipeline-heading" className="space-y-3">
      <h3 id="pipeline-heading" className="section-title">Status</h3>
      <Steps status={status} />
      {canMove ? (
        <div className="flex flex-wrap gap-2">
          {moves.map((m) => (
            <Button key={m.to} variant={m.forward ? 'primary' : 'command'} size="sm" onClick={() => { write.clearError(); setMove(m); }}>
              {m.label}
            </Button>
          ))}
        </div>
      ) : (
        <p className="text-xs text-neutral-600">Your role can view the status but not move it.</p>
      )}
      {write.error && !move && <p role="alert" className="text-sm text-[var(--status-danger-fg)]">{write.error}</p>}
      <ConfirmDialog
        open={move !== null}
        onClose={() => setMove(null)}
        onConfirm={(r) => void confirm(r)}
        title={move ? `${move.label}?` : ''}
        description="The move is recorded in the case history and the register group follows it."
        confirmLabel={move?.label ?? 'Move'}
        variant={move?.forward ? 'info' : 'warning'}
        loading={write.busy !== null}
        reason={{ label: 'Note (optional)', required: false, placeholder: 'e.g. Towed to Ah Seng Motor by Aetos' }}
      >
        {write.error && <p role="alert" className="text-sm text-[var(--status-danger-fg)]">{write.error}</p>}
      </ConfirmDialog>
    </section>
  );
}
