'use client';

import { useCallback, useRef, useState } from 'react';
import { isTickable, type JobDraftRow } from '@/lib/aiJobs/draftRules';
import { SLOT_LABELS } from '@/lib/detailingSlots';
import { postJob } from '@/app/(dashboard)/command-center/_lib/postJob';
import { draftPayload } from '@/app/(dashboard)/command-center/_lib/draftPayload';
import type { DraftRowState } from './draftRowState';

interface Options {
  rows: JobDraftRow[];
  state: Record<string, DraftRowState>;
  onRowState: (key: string, state: DraftRowState) => void;
  onSummary: (text: string) => void;
}

export type Outcome = { row: JobDraftRow } & ({ ok: true; lane: string; moved: boolean } | { ok: false; error: string });

export const laneLabel = (lane: string): string => SLOT_LABELS[lane] ?? lane;

/** One-line chat note for a create run. */
export function summaryOf(outcomes: Outcome[]): string {
  const made = outcomes.flatMap((o) =>
    o.ok ? [`${o.row.vehicleNumber} ${laneLabel(o.lane)}${o.moved ? ' (moved — slot full or past cut-off)' : ''}`] : [],
  );
  const failed = outcomes.flatMap((o) => (o.ok ? [] : [`${o.row.vehicleNumber} — ${o.error}`]));
  const parts: string[] = [];
  if (made.length) parts.push(`Created ${made.length} job${made.length === 1 ? '' : 's'}: ${made.join(', ')}.`);
  if (failed.length) parts.push(`Not created: ${failed.join('; ')}`);
  return parts.join(' ');
}

const phaseOf = (state: Record<string, DraftRowState>, key: string) => state[key]?.phase ?? 'idle';

/**
 * Create flow for an assistant job-draft card: tick boxes, then one
 * POST /api/detailing per ticked row (the Add job form's own payload and call).
 * A created row is never posted again; one failure does not stop the rest.
 */
export function useDraftCreate({ rows, state, onRowState, onSummary }: Options) {
  const [ticked, setTicked] = useState<Set<string>>(
    () => new Set(rows.filter((r) => isTickable(r.status) && phaseOf(state, r.key) === 'idle').map((r) => r.key)),
  );
  const [busy, setBusy] = useState(false);
  // Synchronous guards: a double click sees stale state, refs do not.
  const inFlight = useRef(false);
  const posted = useRef(new Set<string>());

  const canTick = useCallback(
    (row: JobDraftRow) => {
      const phase = phaseOf(state, row.key);
      return isTickable(row.status) && phase !== 'created' && phase !== 'creating' && !posted.current.has(row.key);
    },
    [state],
  );

  const toggle = useCallback(
    (key: string) => {
      const row = rows.find((r) => r.key === key);
      if (!row || !canTick(row)) return;
      setTicked((prev) => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      });
    },
    [rows, canTick],
  );

  const createTicked = useCallback(async () => {
    if (inFlight.current) return;
    const todo = rows.filter((r) => ticked.has(r.key) && canTick(r));
    if (todo.length === 0) return;
    inFlight.current = true;
    setBusy(true);
    const outcomes: Outcome[] = [];
    // Claim every queued row up front, in the stored history: a card remounted
    // mid-run (panel closed and reopened) then sees them as creating, not idle.
    for (const row of todo) {
      posted.current.add(row.key);
      onRowState(row.key, { phase: 'creating' });
    }
    try {
      for (const row of todo) {
        try {
          // react-doctor-disable-next-line react-doctor/async-await-in-loop -- one job at a time on purpose: the server's duplicate check and slot_order/capacity reads race if creates overlap; at most 20 rows
          const result = await postJob(draftPayload(row));
          onRowState(row.key, { phase: 'created', lane: result.effectiveSlot, movedToWaitlist: result.movedToWaitlist });
          outcomes.push({ row, ok: true, lane: result.effectiveSlot, moved: result.movedToWaitlist });
        } catch (err) {
          const error = err instanceof Error ? err.message : 'Failed to add the job';
          posted.current.delete(row.key);
          onRowState(row.key, { phase: 'failed', error });
          outcomes.push({ row, ok: false, error });
        }
      }
      setTicked(new Set());
      onSummary(summaryOf(outcomes));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }, [rows, ticked, canTick, onRowState, onSummary]);

  return { ticked, toggle, createTicked, busy, canTick };
}
