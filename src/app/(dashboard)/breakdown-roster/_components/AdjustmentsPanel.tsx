'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import type { RosterAdjustment, RosterCrewMember } from '@/lib/breakdownRoster/types';
import { fmtSgDate } from '@/lib/sgTime';
import { formatCurrency } from '@/lib/utils';
import { apiFetch, errorMessage } from '../_lib/api';
import { fmtSigned, groupAdjustments } from '../_lib/payout.helpers';
import { crewName } from '../_lib/rosterGrid.helpers';
import { QK_ADJUSTMENTS, QK_PAYOUT } from '../_lib/rosterTypes';

interface Props {
  month: string;
  adjustments: readonly RosterAdjustment[];
  crew: readonly RosterCrewMember[];
  canAdjust: boolean;
}

function AdjustmentLine({ adj, canAdjust, onDelete }: { adj: RosterAdjustment; canAdjust: boolean; onDelete: () => void }) {
  const positive = adj.amount > 0;
  return (
    <li className="flex items-start gap-3 px-4 py-2.5">
      <span className={`w-24 shrink-0 text-right text-sm font-semibold tabular-nums ${positive ? 'text-[var(--status-success-fg)]' : 'text-[var(--status-danger-fg)]'}`}>
        {fmtSigned(adj.amount, formatCurrency)}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm text-charcoal">{adj.reason}</p>
        <p className="text-2xs text-neutral-400">{adj.createdBy ? `${adj.createdBy} · ` : ''}{fmtSgDate(adj.createdAt)}</p>
      </div>
      {canAdjust && (
        <Button variant="ghost" size="compact" onClick={onDelete} aria-label={`Delete adjustment ${fmtSigned(adj.amount, formatCurrency)}: ${adj.reason}`} title="Delete adjustment">
          <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
        </Button>
      )}
    </li>
  );
}

/** This month's adjustments grouped per person, with delete (action `adjust`). */
export default function AdjustmentsPanel({ month, adjustments, crew, canAdjust }: Props) {
  const queryClient = useQueryClient();
  const [pending, setPending] = useState<RosterAdjustment | null>(null);

  const remove = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/breakdown-roster/adjustments?id=${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Adjustment deleted');
      queryClient.invalidateQueries({ queryKey: [QK_ADJUSTMENTS, month] });
      queryClient.invalidateQueries({ queryKey: [QK_PAYOUT, month] });
      setPending(null);
    },
    onError: (e: unknown) => toast.error(errorMessage(e, 'Delete failed')),
  });

  const groups = [...groupAdjustments(adjustments).entries()];

  return (
    <section className="card overflow-hidden" aria-label="Adjustments">
      <div className="flex items-center justify-between border-b border-[var(--color-warm-border)] px-4 py-3">
        <div>
          <p className="text-2xs font-semibold uppercase tracking-[var(--tracking-eyebrow)] text-[var(--color-primary-accessible)]">Adjustments</p>
          <h2 className="text-sm font-semibold text-charcoal">{adjustments.length === 0 ? 'None this month' : `${adjustments.length} this month`}</h2>
        </div>
      </div>
      {groups.length > 0 && (
        <div className="divide-y divide-[var(--color-warm-border)]">
          {groups.map(([userId, list]) => (
            <div key={userId}>
              <p className="bg-neutral-50/80 px-4 py-1.5 text-xs font-semibold uppercase tracking-[var(--tracking-label)] text-neutral-600">{crewName(crew, userId)}</p>
              <ul className="divide-y divide-[var(--color-warm-border)]/60">
                {list.map((adj) => <AdjustmentLine key={adj.id} adj={adj} canAdjust={canAdjust} onDelete={() => setPending(adj)} />)}
              </ul>
            </div>
          ))}
        </div>
      )}
      <ConfirmDialog
        open={pending !== null}
        onClose={() => setPending(null)}
        onConfirm={() => { if (pending) remove.mutate(pending.id); }}
        title="Delete this adjustment?"
        description={pending ? `${fmtSigned(pending.amount, formatCurrency)} for ${crewName(crew, pending.userId)} — "${pending.reason}". The payout total updates immediately.` : undefined}
        confirmLabel="Delete"
        variant="danger"
        loading={remove.isPending}
      />
    </section>
  );
}
