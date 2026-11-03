import { listQueued, removeQueued, type QueuedItem } from '@/lib/offline/queue';
import type { FormState } from '../_components/types';
import { hydrateDraft, splitJobTypes } from './draftHydration';

/**
 * A queued recovery Save / Submit the server refused for a Current Mileage
 * below the last service reading (see `QueuedItem.needsAttention`). The
 * form restores from it so the CCR corrects the reading instead of retyping.
 */

/** This form's mileage-refused queued write (Submit `clientReportId`, Save `clientReportId:save`), newest first. */
export function mileageRefusedItem(items: readonly QueuedItem[], clientReportId: string): QueuedItem | null {
  if (!clientReportId) return null;
  const ids = new Set([clientReportId, `${clientReportId}:save`]);
  let newest: QueuedItem | null = null;
  for (const it of items) {
    if (!ids.has(it.id) || !it.failed || !it.needsAttention) continue;
    if (!newest || it.createdAt > newest.createdAt) newest = it;
  }
  return newest;
}

/**
 * After the report itself was SENT, a mid-job Save still set aside for its
 * mileage is moot (the report supersedes it) — drop it so the job and Sync
 * stop asking for a correction. A Save still waiting, or refused for any
 * other reason, is left alone.
 */
export async function dropRefusedSave(clientReportId: string): Promise<void> {
  const id = `${clientReportId}:save`;
  const save = (await listQueued()).find((it) => it.id === id);
  if (save?.failed && save.needsAttention) await removeQueued(id);
}

/**
 * Form fields carried by the queued body. A Save carries the full draft; a
 * Submit carries the report fields (job types as CSV). Both go through
 * `hydrateDraft`, so only known, well-typed, non-linkage keys apply.
 */
export function queuedFormPatch(item: QueuedItem): Partial<FormState> {
  if (typeof item.body !== 'object' || item.body === null) return {};
  const body = item.body as Record<string, unknown>;
  if (item.kind === 'detailing-save') {
    const draft = body.draft;
    return typeof draft === 'object' && draft !== null ? hydrateDraft(draft as Record<string, unknown>) : {};
  }
  const purpose = typeof body.purposeOfDetail === 'string' ? splitJobTypes(body.purposeOfDetail) : undefined;
  return hydrateDraft({ ...body, ...(purpose ? { purposeOfDetail: purpose } : {}) });
}
