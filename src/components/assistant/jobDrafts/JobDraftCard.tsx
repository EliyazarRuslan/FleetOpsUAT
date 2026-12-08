'use client';

import { useId, useState } from 'react';
import dynamic from 'next/dynamic';
import Button from '@/components/ui/Button';
import { fmtDate } from '@/lib/format/date';
import type { JobDraftResult, JobDraftRow } from '@/lib/aiJobs/draftRules';
import { draftFormValues } from '@/app/(dashboard)/command-center/_lib/draftPayload';
import type { PostJobResult, SavedJobKey } from '@/app/(dashboard)/command-center/_lib/postJob';
import type { DraftRowState } from './draftRowState';
import DraftRowItem from './DraftRowItem';
import { summaryOf, useDraftCreate } from './useDraftCreate';

// The Add job form is only needed when someone presses Edit — keep it out of every page's bundle.
const CreateJobModal = dynamic(() => import('@/app/(dashboard)/command-center/_components/CreateJobModal'), { ssr: false });

const IDLE: DraftRowState = { phase: 'idle' };

interface JobDraftCardProps {
  drafts: JobDraftResult;
  state: Record<string, DraftRowState>;
  onRowState: (key: string, state: DraftRowState) => void;
  onSummary: (text: string) => void;
  /** A newer draft card exists below: this one is read-only so the same job is not created twice. */
  frozen?: boolean;
}

function heading(rows: JobDraftRow[]): string {
  const dates = [...new Set(rows.map((r) => r.date).filter(Boolean))].map((d) => fmtDate(d)).join(', ');
  return `${rows.length} job${rows.length === 1 ? '' : 's'} to review${dates ? ` · ${dates}` : ''}`;
}

/**
 * Preview of AI-drafted Command Center jobs under an assistant reply. Data
 * comes from the server's draft_jobs result only. Nothing is saved until the
 * user presses Create (or saves a row through Edit → the Add job form).
 */
export default function JobDraftCard({ drafts, state, onRowState, onSummary, frozen = false }: JobDraftCardProps) {
  const { rows } = drafts;
  const headingId = useId();
  const { ticked, toggle, createTicked, busy, canTick } = useDraftCreate({ rows, state, onRowState, onSummary });
  const [editing, setEditing] = useState<JobDraftRow | null>(null);
  const count = rows.filter((r) => ticked.has(r.key) && canTick(r)).length;

  function onEdited(row: JobDraftRow, result?: PostJobResult, saved?: SavedJobKey) {
    const lane = result?.effectiveSlot || row.timeSlot;
    const moved = result?.movedToWaitlist === true;
    // Edit may change the plate or date — record what was actually saved.
    const plate = saved?.vehicleNumber && saved.vehicleNumber !== row.vehicleNumber ? saved.vehicleNumber : undefined;
    const day = saved?.date && saved.date !== row.date ? saved.date : undefined;
    onRowState(row.key, {
      phase: 'created',
      lane,
      movedToWaitlist: moved,
      ...(plate ? { vehicleNumber: plate } : {}),
      ...(day ? { date: day } : {}),
    });
    onSummary(summaryOf([{ row: { ...row, vehicleNumber: plate ?? row.vehicleNumber }, ok: true, lane, moved }]));
    setEditing(null);
  }

  const values = editing ? draftFormValues(editing) : null;
  return (
    <section aria-labelledby={headingId} className="mt-3 overflow-hidden rounded-md border border-warm-border bg-surface-raised">
      <h4 id={headingId} className="border-b border-warm-border px-3 py-2 text-xs font-semibold text-ink">
        {heading(rows)}
      </h4>
      <ul>
        {rows.map((row) => (
          <DraftRowItem
            key={row.key}
            row={row}
            state={state[row.key] ?? IDLE}
            ticked={ticked.has(row.key) && canTick(row)}
            tickable={canTick(row)}
            busy={busy}
            frozen={frozen}
            onToggle={() => toggle(row.key)}
            onEdit={() => setEditing(row)}
          />
        ))}
      </ul>
      <div className="flex items-center justify-between gap-3 border-t border-warm-border px-3 py-2">
        {frozen ? (
          <p className="text-xs text-neutral-600">Replaced by the newer draft below — create from that one.</p>
        ) : (
          <>
            <p className="text-xs text-neutral-600">Nothing is saved until you press Create.</p>
            <Button size="sm" onClick={() => void createTicked()} disabled={count === 0} loading={busy}>
              {`Create ${count} job${count === 1 ? '' : 's'}`}
            </Button>
          </>
        )}
      </div>
      {editing && values && !frozen && (
        <CreateJobModal
          date={editing.date}
          pics={[]}
          layout="flat"
          initialForm={values.form}
          initialPairs={values.pairs}
          onClose={() => setEditing(null)}
          onCreated={(result, saved) => onEdited(editing, result, saved)}
        />
      )}
    </section>
  );
}
