'use client';

import { useMemo, useState } from 'react';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import type { DraftAction, Preview } from '../../_lib/assessment/draft';
import { groupLines, markNumbers, money } from '../../_lib/assessment/format';
import type { AssessmentView, RemovedAdjustedLine } from '../../_lib/assessment/types';
import AssessmentPanel from './AssessmentPanel';
import LineRow from './LineRow';
import ManualLineForm from './ManualLineForm';

interface AssessmentLinesProps {
  view: AssessmentView;
  preview: Preview;
  dispatch: (a: DraftAction) => void;
  readOnly: boolean;
}

function RemovedLines({ lines, readOnly, dispatch }: { lines: readonly RemovedAdjustedLine[]; readOnly: boolean; dispatch: (a: DraftAction) => void }) {
  if (lines.length === 0) return null;
  return (
    <div className="flex flex-col gap-1 border-t border-[var(--color-warm-border)] pt-3">
      <h4 className="text-xs font-semibold uppercase tracking-[var(--tracking-label)] text-neutral-500">Removed</h4>
      <ul className="flex flex-col">
        {lines.map((l) => (
          <li key={l.lineKey} className="flex items-start justify-between gap-3 py-1.5 text-sm">
            <span className="flex min-w-0 flex-col">
              <span className="text-neutral-500 line-through">{l.label} · {money(l.engineAmount)}</span>
              <span className="text-xs text-neutral-600">Reason: {l.removeReason || '—'}</span>
            </span>
            {!readOnly && (
              <Button variant="ghost" size="compact" onClick={() => dispatch({ type: 'restoreLine', lineKey: l.lineKey })} aria-label={`Restore ${l.label}`}>
                Restore
              </Button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Lines grouped by repair type, the removed list, and "add manual charge". */
export default function AssessmentLines({ view, preview, dispatch, readOnly }: AssessmentLinesProps) {
  const [adding, setAdding] = useState(false);
  const numbers = useMemo(() => markNumbers(view.inputs.marks), [view.inputs.marks]);
  const groups = groupLines(preview.result.lines);

  return (
    <AssessmentPanel
      title="Charges"
      aside={!readOnly && !adding && <Button variant="command" size="sm" onClick={() => setAdding(true)}>Add manual charge</Button>}
    >
      {groups.length === 0 && <EmptyState compact bare title="No charges" description="Nothing on this check-in is billable." />}
      {groups.map((g) => (
        <div key={g.id} className="flex flex-col">
          <h4 className="text-xs font-semibold uppercase tracking-[var(--tracking-label)] text-neutral-500">{g.title}</h4>
          <ul className="flex flex-col">
            {g.lines.map((l) => (
              <LineRow key={l.lineKey} line={l} numbers={numbers} readOnly={readOnly} dispatch={dispatch} priceNeededThreshold={view.priceNeededManagerThreshold} />
            ))}
          </ul>
        </div>
      ))}
      {adding && <ManualLineForm dispatch={dispatch} onDone={() => setAdding(false)} />}
      <RemovedLines lines={preview.result.removed} readOnly={readOnly} dispatch={dispatch} />
    </AssessmentPanel>
  );
}
