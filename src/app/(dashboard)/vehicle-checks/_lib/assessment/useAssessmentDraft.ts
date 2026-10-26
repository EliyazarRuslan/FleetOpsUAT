import { useCallback, useMemo, useState } from 'react';
import { draftFromView, draftReducer, previewOf, repriceNeeded, sameDraft, type AssessmentDraft, type DraftAction, type Preview } from './draft';
import type { AssessmentView } from './types';

interface Held { version: string; draft: AssessmentDraft }

const versionOf = (v: AssessmentView) => `${v.id}:${v.rowVersion}`;

export interface AssessmentDraftState {
  draft: AssessmentDraft | null;
  dispatch: (action: DraftAction) => void;
  preview: Preview | null;
  dirty: boolean;
  /** Price table / allowance / panels changed: the server re-prices on save. */
  reprice: boolean;
  /** A 409 for this version: the CCE must reload before saving again. */
  conflict: boolean;
  markConflict: () => void;
}

/**
 * The CCE's working copy, tied to the server version it was made from. A new
 * rowVersion (own save, reload) starts a fresh copy from the server's answer —
 * derived during render, so there is no reset effect.
 */
export function useAssessmentDraft(view: AssessmentView | undefined): AssessmentDraftState {
  const [held, setHeld] = useState<Held | null>(null);
  const [conflictAt, setConflictAt] = useState<string | null>(null);
  const version = view ? versionOf(view) : null;
  const saved = useMemo(() => (view ? draftFromView(view) : null), [view]);
  const draft = held && held.version === version ? held.draft : saved;

  const dispatch = useCallback((action: DraftAction) => {
    if (!view) return;
    const v = versionOf(view);
    setHeld((prev) => ({ version: v, draft: draftReducer(prev && prev.version === v ? prev.draft : draftFromView(view), action) }));
  }, [view]);

  const markConflict = useCallback(() => setConflictAt(version), [version]);
  const preview = useMemo(() => (view && draft ? previewOf(view, draft) : null), [view, draft]);

  return {
    draft,
    dispatch,
    preview,
    dirty: Boolean(draft && saved && !sameDraft(draft, saved)),
    reprice: Boolean(draft && saved && repriceNeeded(saved, draft)),
    conflict: version !== null && conflictAt === version,
    markConflict,
  };
}
