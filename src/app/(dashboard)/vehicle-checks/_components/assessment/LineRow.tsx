'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import StatusBadge from '@/components/ui/StatusBadge';
import type { DraftAction } from '../../_lib/assessment/draft';
import { markRefs, money } from '../../_lib/assessment/format';
import type { AdjustedLine } from '../../_lib/assessment/types';
import LineEditForm from './LineEditForm';

interface LineRowProps {
  line: AdjustedLine;
  numbers: ReadonlyMap<string, number>;
  readOnly: boolean;
  dispatch: (a: DraftAction) => void;
  priceNeededThreshold: number;
}

function LineFlag({ line }: { line: AdjustedLine }) {
  if (line.raised && !line.approved) return <StatusBadge tone="warning" size="sm">Needs manager</StatusBadge>;
  if (line.raised) return <StatusBadge tone="success" size="sm">Raise approved</StatusBadge>;
  if (line.engineAmount !== null && line.amount !== null && line.amount < line.engineAmount) return <StatusBadge tone="info" size="sm">Lowered</StatusBadge>;
  return null;
}

function Amount({ line }: { line: AdjustedLine }) {
  if (line.amount === null) return <StatusBadge tone="warning" size="sm">Price needed</StatusBadge>;
  return <span className="text-sm font-semibold tabular-nums text-charcoal">{money(line.amount)}</span>;
}

function LineMeta({ line, numbers }: { line: AdjustedLine; numbers: ReadonlyMap<string, number> }) {
  const refs = markRefs(line.markIds, numbers);
  const engine = line.manual ? 'Manual' : line.engineAmount === null ? 'No rate card price' : `Rate card ${money(line.engineAmount)}`;
  return (
    <span className="flex flex-col gap-0.5 text-xs text-neutral-500">
      <span className="tabular-nums">{[engine, refs].filter(Boolean).join(' · ')}</span>
      {line.adjustReason && <span className="text-neutral-600">Reason: {line.adjustReason}</span>}
    </span>
  );
}


/** One charge: engine vs current amount, flags, reasons, inline edit and remove. */
export default function LineRow({ line, numbers, readOnly, dispatch, priceNeededThreshold }: LineRowProps) {
  const [mode, setMode] = useState<'view' | 'edit' | 'remove'>('view');
  const remove = () => (line.manual ? dispatch({ type: 'removeManual', id: line.lineKey.slice('manual:'.length) }) : setMode('remove'));

  return (
    <li className="flex flex-col gap-2 border-t border-[var(--color-warm-border)] py-3 first:border-t-0">
      <div className="flex items-start justify-between gap-3">
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="text-sm font-medium text-charcoal">{line.label}</span>
          <LineMeta line={line} numbers={numbers} />
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          <Amount line={line} />
          <LineFlag line={line} />
        </span>
      </div>
      {!readOnly && mode !== 'edit' && (
        <div className="flex gap-2">
          {!line.manual && <Button variant="ghost" size="compact" onClick={() => setMode('edit')} aria-label={`Edit ${line.label}`}>Edit</Button>}
          <Button variant="ghost" size="compact" onClick={remove} aria-label={`Remove ${line.label}`}>Remove</Button>
        </div>
      )}
      {mode === 'edit' && (
        <LineEditForm
          line={line}
          priceNeededThreshold={priceNeededThreshold}
          onCancel={() => setMode('view')}
          onApply={(amount, reason) => {
            dispatch({ type: 'editLine', lineKey: line.lineKey, engineAmount: line.engineAmount, amount, reason });
            setMode('view');
          }}
        />
      )}
      <ConfirmDialog
        open={mode === 'remove'}
        onClose={() => setMode('view')}
        onConfirm={({ reason }) => {
          dispatch({ type: 'removeLine', lineKey: line.lineKey, reason });
          setMode('view');
        }}
        title={`Remove "${line.label}"?`}
        description="The customer will not be charged for it. The reason is kept in the audit trail."
        confirmLabel="Remove line"
        variant="warning"
        reason={{ label: 'Reason', placeholder: 'e.g. damage was pre-existing' }}
      />
    </li>
  );
}
