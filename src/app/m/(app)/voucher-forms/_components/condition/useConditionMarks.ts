'use client';

// Immutable mark state for one condition: add / move / update / delete / undo,
// numbering (creation order across views) and per-view counts. The reducer is
// exported pure so it is tested without React.
import { useCallback, useMemo, useReducer } from 'react';
import { genId } from '@/lib/mobile/client';
import type { DiagramView, MarkStatus } from '@/lib/vehicleCondition/types';
import { clampUnit, markNumbers, viewCounts, type MarkView } from './markModel';
import { reconcileMarks, type CarriedSource } from './reconcile';

export type MarkPatch = Partial<Pick<MarkView, 'damageType' | 'severity' | 'note' | 'status'>>;

export interface MarksState {
  marks: readonly MarkView[];
  /** Last deleted mark + where it sat, for a single-level undo. */
  deleted: { mark: MarkView; index: number } | null;
}

export type MarksAction =
  | { type: 'add'; id: string; view: DiagramView; x: number; y: number }
  | { type: 'move'; id: string; x: number; y: number }
  | { type: 'update'; id: string; patch: MarkPatch }
  | { type: 'delete'; id: string }
  | { type: 'undo' }
  | { type: 'reset'; marks: readonly MarkView[] }
  /** Adopt the server's carried marks (+ uncited baseline marks under the pre-minted `ids`). */
  | { type: 'reconcile'; server: readonly CarriedSource[]; baseline: readonly CarriedSource[]; ids: readonly string[]; pruneStale?: boolean };

/** A baseline mark may only flip between "still there" and "repaired". */
const BASELINE_STATUSES: ReadonlySet<MarkStatus> = new Set(['PRE_EXISTING', 'RESOLVED']);

function patchFor(mark: MarkView, patch: MarkPatch): MarkPatch {
  if (!mark.fromBaseline) return patch;
  return patch.status && BASELINE_STATUSES.has(patch.status) ? { status: patch.status } : {};
}

function mapMark(state: MarksState, id: string, fn: (m: MarkView) => MarkView): MarksState {
  let changed = false;
  const marks = state.marks.map((m) => {
    if (m.id !== id) return m;
    const next = fn(m);
    changed = changed || next !== m;
    return next;
  });
  return changed ? { ...state, marks } : state;
}

export function marksReducer(state: MarksState, action: MarksAction): MarksState {
  switch (action.type) {
    case 'add': {
      const mark: MarkView = {
        id: action.id,
        view: action.view,
        x: clampUnit(action.x),
        y: clampUnit(action.y),
        damageType: 'SCRATCH',
        severity: 'MINOR',
        note: '',
        status: 'NEW',
      };
      return { ...state, marks: [...state.marks, mark] };
    }
    case 'move':
      return mapMark(state, action.id, (m) =>
        m.fromBaseline ? m : { ...m, x: clampUnit(action.x), y: clampUnit(action.y) },
      );
    case 'update':
      return mapMark(state, action.id, (m) => {
        const patch = patchFor(m, action.patch);
        return Object.keys(patch).length === 0 ? m : { ...m, ...patch };
      });
    case 'delete': {
      const index = state.marks.findIndex((m) => m.id === action.id);
      if (index < 0 || state.marks[index].fromBaseline) return state;
      return { marks: state.marks.filter((m) => m.id !== action.id), deleted: { mark: state.marks[index], index } };
    }
    case 'undo': {
      if (!state.deleted) return state;
      const { mark, index } = state.deleted;
      const marks = [...state.marks.slice(0, index), mark, ...state.marks.slice(index)];
      return { marks, deleted: null };
    }
    case 'reset':
      return { marks: action.marks, deleted: null };
    case 'reconcile': {
      let i = 0;
      const marks = reconcileMarks(state.marks, action.server, action.baseline, () => action.ids[i++] ?? genId(), { pruneStale: action.pruneStale });
      return marks === state.marks ? state : { ...state, marks };
    }
  }
}

export function useConditionMarks(initial: readonly MarkView[]) {
  const [state, dispatch] = useReducer(marksReducer, initial, (marks) => ({ marks, deleted: null }));

  const add = useCallback((view: DiagramView, x: number, y: number): string => {
    const id = genId();
    dispatch({ type: 'add', id, view, x, y });
    return id;
  }, []);
  const move = useCallback((id: string, x: number, y: number) => dispatch({ type: 'move', id, x, y }), []);
  const update = useCallback((id: string, patch: MarkPatch) => dispatch({ type: 'update', id, patch }), []);
  const remove = useCallback((id: string) => dispatch({ type: 'delete', id }), []);
  const undo = useCallback(() => dispatch({ type: 'undo' }), []);
  const reset = useCallback((marks: readonly MarkView[]) => dispatch({ type: 'reset', marks }), []);
  const reconcile = useCallback(
    (server: readonly CarriedSource[], baseline: readonly CarriedSource[] = [], pruneStale = false) =>
      dispatch({ type: 'reconcile', server, baseline, ids: baseline.map(() => genId()), pruneStale }),
    [],
  );

  const numbers = useMemo(() => markNumbers(state.marks), [state.marks]);
  const counts = useMemo(() => viewCounts(state.marks), [state.marks]);

  return {
    marks: state.marks,
    lastDeleted: state.deleted?.mark ?? null,
    numbers,
    counts,
    add,
    move,
    update,
    remove,
    undo,
    reset,
    reconcile,
  };
}
