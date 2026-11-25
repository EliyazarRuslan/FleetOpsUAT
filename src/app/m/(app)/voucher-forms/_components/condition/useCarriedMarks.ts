'use client';

// Keeps one check-in card in step with the server's carried check-out marks:
// reconciles on every GET (refetch) and every live save, and makes sure a PUT
// never leaves out a carried mark the server is known to hold.
import { useCallback, useEffect, useMemo, useReducer } from 'react';
import { genId } from '@/lib/mobile/client';
import type { ApiBaseline, ApiCondition, ApiMark } from './conditionApi';
import type { MarkView } from './markModel';
import { reconcileMarks, type CarriedSource } from './reconcile';

type Reconcile = (server: readonly CarriedSource[], baseline?: readonly CarriedSource[], pruneStale?: boolean) => void;

const replace = (_: readonly ApiMark[], next: readonly ApiMark[]) => next;
const NONE: readonly ApiMark[] = [];

export function useCarriedMarks(args: {
  marks: readonly MarkView[];
  reconcile: Reconcile;
  /** The section's condition marks from the latest GET /conditions. */
  serverMarks: readonly ApiMark[] | undefined;
  baseline: ApiBaseline | null;
  /** The GET answered for this section, so `baseline` (even null) is the truth: stale carried marks go. */
  baselineKnown?: boolean;
}) {
  const { marks, reconcile, serverMarks, baseline, baselineKnown = false } = args;
  const [known, setKnown] = useReducer(replace, serverMarks ?? NONE);

  // A refetched GET (e.g. after the check-out leg locked) brings the carry.
  useEffect(() => {
    reconcile(serverMarks ?? NONE, baseline?.marks ?? NONE, baselineKnown);
    if (serverMarks) setKnown(serverMarks);
  }, [baseline, baselineKnown, reconcile, serverMarks]);

  const onSaved = useCallback(
    (condition: unknown) => {
      const saved = (condition as Partial<ApiCondition> | null)?.marks;
      if (!Array.isArray(saved)) return;
      reconcile(saved);
      setKnown(saved);
    },
    [reconcile],
  );

  /** What a PUT sends: local marks plus any server-known carried mark the phone lacks. */
  const outgoing = useMemo(() => reconcileMarks(marks, known, NONE, genId), [known, marks]);

  return { outgoing, onSaved };
}
