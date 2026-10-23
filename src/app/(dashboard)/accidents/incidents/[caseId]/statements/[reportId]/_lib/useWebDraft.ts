'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';
import { typedNrics, type DraftForm, type NricMasks } from '@/lib/accidents/mobile/draft';
import type { StaffStatementDto } from '@/lib/accidents/web/types';
import { incidentApi, IncidentApiError, incidentKeys } from '@/app/(dashboard)/accidents/_lib/incidentApi';
import { createDraftStore, type DraftStore } from './draftStore';
import { loadErrorText, type SaveStatus } from './editorModel';

/** Debounce between the last edit and the autosave (spec §4: 800 ms). */
const AUTOSAVE_DELAY_MS = 800;

export interface WebDraft {
  dto: StaffStatementDto | undefined;
  form: DraftForm;
  masks: NricMasks;
  ready: boolean;
  loadError: string | null;
  save: SaveStatus;
  /** A typed NRIC exists only in this screen until its autosave lands. */
  nricPending: boolean;
  setSection: DraftStore['setSection'];
  /** Save now if anything is unsaved; true when the server has the latest form. */
  flush: () => Promise<boolean>;
  /** Run a revision-bumping upload after any queued save. */
  inLine: DraftStore['inLine'];
  reload: () => void;
}

/**
 * Office SAS draft: load the masked statement, edit in memory, autosave 800 ms
 * after the last edit with revision tracking. No offline queue, no storage —
 * a typed NRIC lives in memory only until its autosave succeeds.
 */
export function useWebDraft(caseId: string, reportId: string): WebDraft {
  const [store] = useState(() => createDraftStore((form, revision) => incidentApi.autosave(caseId, reportId, form, revision), AUTOSAVE_DELAY_MS));
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  const query = useQuery<StaffStatementDto, Error>({
    queryKey: incidentKeys.statement(caseId, reportId),
    // Seeding happens here, outside render; later refetches (files added) never overwrite edits.
    queryFn: async () => {
      const dto = await incidentApi.statement(caseId, reportId);
      store.seed(dto);
      return dto;
    },
    retry: (count, err) => !(err instanceof IncidentApiError && err.status < 500) && count < 2,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    staleTime: Infinity,
  });

  // Leaving with an edit still debouncing: send it now.
  useEffect(() => () => {
    if (store.cancel()) void store.flush();
  }, [store]);

  return {
    dto: query.data,
    form: state.snap.form,
    masks: state.snap.masks,
    ready: state.seeded,
    loadError: query.error ? loadErrorText(query.error) : null,
    save: state.save,
    nricPending: Object.keys(typedNrics(state.snap.form)).length > 0,
    setSection: store.setSection,
    flush: store.flush,
    inLine: store.inLine,
    reload: () => {
      store.reset();
      void query.refetch();
    },
  };
}
