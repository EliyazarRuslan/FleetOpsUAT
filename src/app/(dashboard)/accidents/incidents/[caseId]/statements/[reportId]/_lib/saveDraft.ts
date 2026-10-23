/**
 * One office autosave round trip (spec 2026-10-23 §4). Typed NRICs go to the
 * server in this request only; once it succeeds they are dropped from memory
 * and only their masks are kept. Nothing here touches storage or logs a value.
 */
import { forgetSavedNrics, patchForm, typedNrics, type DraftForm, type NricMasks } from '@/lib/accidents/mobile/draft';
import { saveFailure, type SaveStatus } from './editorModel';

export interface DraftSnapshot {
  form: DraftForm;
  masks: NricMasks;
  revision: number | undefined;
  /** A 409 stops autosave until the statement is reloaded. */
  blocked: boolean;
}

export interface SaveDeps {
  /** The live snapshot (read when the save starts and again when it lands). */
  read: () => DraftSnapshot;
  /** Commit a new snapshot (form / masks / revision). */
  write: (next: Partial<DraftSnapshot>) => void;
  report: (status: SaveStatus) => void;
  autosave: (form: Record<string, unknown>, expectedRevision?: number) => Promise<{ revision: number }>;
}

export async function saveDraftOnce(deps: SaveDeps): Promise<boolean> {
  const start = deps.read();
  if (start.blocked) return false;
  const body = patchForm(start.form, true);
  const sent = typedNrics(body);
  deps.report({ state: 'saving', message: '' });
  try {
    const out = await deps.autosave(body as Record<string, unknown>, start.revision);
    const now = deps.read();
    deps.write({ revision: out.revision, ...forgetSavedNrics(now.form, now.masks, sent) });
    deps.report({ state: 'saved', message: '' });
    return true;
  } catch (error) {
    const failure = saveFailure(error);
    if (failure.state === 'conflict') deps.write({ blocked: true });
    else console.error('[accident statement] autosave failed:', error instanceof Error ? error.message : 'unknown error');
    deps.report(failure);
    return false;
  }
}
