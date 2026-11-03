'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { useOfflineQueue } from '@/lib/offline/useOfflineQueue';
import { forgetSavedNrics, fromServerForm, typedNrics, type DraftForm, type NricMasks } from '@/lib/accidents/mobile/draft';
import { nowSgtIso } from '@/lib/accidents/mobile/format';
import { saveDraft, statementPath, statementQueueState, type QueueFacts } from '@/lib/accidents/mobile/sync';
import type { MobileStatementDto } from '@/server/accidents/mobile/dto';

/** Debounce between the last edit and the autosave (spec §4: 800 ms). */
const AUTOSAVE_DELAY_MS = 800;

export type SaveState = 'idle' | 'saving' | 'saved' | 'on-phone' | 'conflict' | 'error';

export interface FlushResult {
  queued: boolean;
  nricPending: boolean;
  ok: boolean;
}

export interface AccidentDraft {
  dto: MobileStatementDto | undefined;
  form: DraftForm;
  masks: NricMasks;
  ready: boolean;
  loadError: string | null;
  save: { state: SaveState; message: string };
  facts: QueueFacts;
  /** NRICs typed here that only exist in this phone's memory. */
  nricPending: boolean;
  setSection: <K extends keyof DraftForm>(key: K, value: DraftForm[K]) => void;
  /** Save the form now (before signing): was it queued, and is an NRIC still only on this phone? */
  flush: () => Promise<FlushResult>;
  reload: () => void;
}

/** A brand-new statement (created offline): the accident starts now, in Singapore. */
const blankForm = (): DraftForm => ({ accident: { occurredAt: nowSgtIso(), country: 'Singapore' }, parties: {} });

function loadErrorText(error: unknown, createQueued: boolean): string | null {
  if (!error || createQueued) return null;
  return error instanceof MobileApiError ? error.message : 'Could not load this statement.';
}

export function useAccidentDraft(ref: string): AccidentDraft {
  const { items } = useOfflineQueue();
  const facts = statementQueueState(items, ref);
  const query = useQuery<MobileStatementDto, Error>({
    queryKey: ['mobile-accident', ref],
    queryFn: ({ signal }) => mobileApi.get<MobileStatementDto>(statementPath(ref), signal),
    enabled: Boolean(ref),
    retry: (count, err) => !(err instanceof MobileApiError && err.status < 500) && count < 2,
    staleTime: Infinity,
  });

  const [seeded, setSeeded] = useState<string | null>(null);
  const [form, setForm] = useState<DraftForm>(blankForm);
  const [masks, setMasks] = useState<NricMasks>({});
  const [revision, setRevision] = useState<number | undefined>(undefined);
  const [save, setSave] = useState<AccidentDraft['save']>({ state: 'idle', message: '' });

  // Seed once from the server (render-time adjustment, never an effect); a
  // statement still being created on this phone starts blank.
  const seedKey = query.data ? `${query.data.id}:${query.data.revision}` : facts.createQueued ? 'local' : null;
  if (seedKey && seeded === null) {
    setSeeded(seedKey);
    if (query.data) {
      const split = fromServerForm(query.data.form as Record<string, unknown>);
      setForm({ ...split.form, parties: split.form.parties ?? {} });
      setMasks(split.masks);
      setRevision(query.data.revision);
    }
  }

  // Saves run from timers / handlers after a commit, so syncing here is never stale for them.
  const latest = useRef({ form, revision, masks, createQueued: facts.createQueued });
  useEffect(() => {
    latest.current = { form, revision, masks, createQueued: facts.createQueued };
  }, [form, revision, masks, facts.createQueued]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const runSave = useCallback(async (): Promise<FlushResult> => {
    timer.current = null;
    const now = latest.current;
    const pending = Object.keys(typedNrics(now.form)).length > 0;
    setSave({ state: 'saving', message: '' });
    try {
      const out = await saveDraft(ref, now.form, { revision: now.revision, createQueued: now.createQueued });
      if (out.status === 'conflict') {
        setSave({ state: 'conflict', message: out.message });
        return { queued: false, nricPending: pending, ok: false };
      }
      if (out.status === 'queued') {
        setSave({ state: 'on-phone', message: '' });
        return { queued: true, nricPending: pending, ok: true };
      }
      setRevision(out.revision);
      const forgot = forgetSavedNrics(latest.current.form, latest.current.masks, out.sentNrics);
      setForm(forgot.form);
      setMasks(forgot.masks);
      setSave({ state: 'saved', message: '' });
      return { queued: false, nricPending: false, ok: true };
    } catch (error) {
      console.error('[accident draft] autosave failed:', error);
      setSave({ state: 'error', message: error instanceof Error ? error.message : 'Could not save' });
      return { queued: false, nricPending: pending, ok: false };
    }
  }, [ref]);

  /** Cancel a debounced save; true when one was pending. */
  const cancelPending = useCallback((): boolean => {
    const pending = timer.current;
    if (!pending) return false;
    clearTimeout(pending);
    timer.current = null;
    return true;
  }, []);

  const setSection = useCallback(<K extends keyof DraftForm>(key: K, value: DraftForm[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    cancelPending();
    timer.current = setTimeout(() => void runSave(), AUTOSAVE_DELAY_MS);
  }, [runSave, cancelPending]);

  const flush = useCallback(async () => {
    cancelPending();
    return runSave();
  }, [runSave, cancelPending]);

  // Leaving the screen with an edit still debouncing: send it (or queue it) now.
  useEffect(() => () => {
    if (cancelPending()) void runSave();
  }, [runSave, cancelPending]);

  const reload = useCallback(() => {
    setSeeded(null);
    setSave({ state: 'idle', message: '' });
    void query.refetch();
  }, [query]);

  return {
    dto: query.data,
    form,
    masks,
    ready: seeded !== null,
    loadError: loadErrorText(query.error, facts.createQueued),
    save,
    facts,
    nricPending: Object.keys(typedNrics(form)).length > 0,
    setSection,
    flush,
    reload,
  };
}
