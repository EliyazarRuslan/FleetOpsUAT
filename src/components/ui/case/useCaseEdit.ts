'use client';

import { useState } from 'react';
import { draftChanges, recordSaved, savedValue, type CaseValues, type SavedOverlay } from './caseEdit';

interface UseCaseEditOptions {
  /** Current values of the editable fields (strings; '' for empty). */
  values: CaseValues;
  /** Persist the changed fields only. Throw to keep the draft open with an error. */
  onSave: (changes: CaseValues) => void | Promise<void>;
  /** Record id; a draft started for another record is dropped (e.g. a drawer switching cases). */
  scope?: string | null;
}

export interface CaseEditApi {
  editing: boolean;
  draft: CaseValues;
  /** True while there are unsaved edits — the container guards closing on it. */
  dirty: boolean;
  /** Number of fields that differ from the values at Edit. */
  changeCount: number;
  saving: boolean;
  error: string | null;
  start: () => void;
  set: (key: string, value: string) => void;
  cancel: () => void;
  save: () => Promise<void>;
  /** Value to show in read mode: saved edits win until the source refreshes. */
  display: (key: string, current: string) => string;
}

const rekeyValues = (vals: CaseValues, rekey: (k: string) => string): CaseValues =>
  Object.fromEntries(Object.entries(vals).map(([k, v]) => [rekey(k), v]));

interface EditState {
  scope: string | null;
  initial: CaseValues;
  draft: CaseValues;
}

/**
 * Read-only-by-default edit state for a case section: Edit snapshots the
 * values into a draft, Save sends only what changed, Cancel drops the draft.
 */
export function useCaseEdit({ values, onSave, scope = null }: UseCaseEditOptions): CaseEditApi {
  const [raw, setState] = useState<EditState | null>(null);
  const state = raw && raw.scope === scope ? raw : null;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<SavedOverlay>({});

  const changes = state ? draftChanges(state.initial, state.draft) : {};
  const scoped = (key: string) => `${scope ?? ''}::${key}`;
  const shownValue = (key: string, current: string) => savedValue(saved, scoped(key), current);
  const changeCount = Object.keys(changes).length;
  const dirty = changeCount > 0;

  const start = () => {
    const shown = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, shownValue(k, v)]));
    setError(null);
    setState({ scope, initial: shown, draft: shown });
  };
  const set = (key: string, value: string) =>
    setState((prev) => (prev ? { ...prev, draft: { ...prev.draft, [key]: value } } : prev));
  const cancel = () => { setError(null); setState(null); };

  const save = async () => {
    if (!state) return;
    if (!dirty) { setState(null); return; }
    setSaving(true);
    setError(null);
    try {
      await onSave(changes);
      const next = recordSaved(saved, rekeyValues(state.initial, scoped), rekeyValues(changes, scoped));
      setSaved(next);
      setState(null);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'Could not save. Try again.');
    } finally {
      setSaving(false);
    }
  };

  return {
    editing: state !== null,
    draft: state?.draft ?? values,
    dirty,
    changeCount,
    saving,
    error,
    start,
    set,
    cancel,
    save,
    display: shownValue,
  };
}
