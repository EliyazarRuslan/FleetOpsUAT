/**
 * Save a voucher section's vehicle condition now, or queue it (plan Task 2.4).
 *
 * PUT /api/mobile/voucher-forms/[id]/conditions/[sectionKey], queue kind
 * `vehicle-condition`:
 *  - latest wins: the queue id is per voucher + section, so a newer save
 *    replaces an older unsent one (the condition id in the body is stable);
 *  - a local mirror `{ payload, savedAt }` survives a reload before the
 *    queued PUT syncs — the condition payload ONLY (readings, marks, remarks,
 *    GPS); no customer email / agreement is ever stored on the phone;
 *  - 409 SECTION_LOCKED → set aside for /m/sync with a clear message;
 *    409 ID_CONFLICT + existingId → adopt the server's id once and retry
 *    (live here; queued via `adoptExistingIdOnce`); 503 BUSY → the queue's
 *    transient backoff.
 */
import type { z } from 'zod';
import { ownerScopedKey } from '@/lib/mobile/sessionOwner';
import type { CompareResult } from '@/lib/vehicleCondition/compare';
import type { conditionInputSchema } from '@/lib/vehicleCondition/schemas';
import { idbStorage } from './idbStorage';
import { submitOrQueue } from './submitOrQueue';

export const VEHICLE_CONDITION_KIND = 'vehicle-condition';

export type ConditionPayload = z.input<typeof conditionInputSchema>;

export interface ConditionSaveResponse<TCondition = unknown> {
  condition: TCondition;
  compare: CompareResult;
}

export type ConditionSaveResult<TCondition = unknown> =
  | { status: 'saved'; data: ConditionSaveResponse<TCondition> }
  | { status: 'queued' }
  | { status: 'locked' }
  | { status: 'conflict'; code?: string };

export function conditionQueueId(voucherId: string | number, sectionKey: string): string {
  return ownerScopedKey(`condition:${voucherId}:${sectionKey}`);
}

function mirrorKey(voucherId: string | number, sectionKey: string): string {
  return ownerScopedKey(`condition-draft:${voucherId}:${sectionKey}`);
}

interface StoredCondition {
  payload: ConditionPayload;
  savedAt: number;
}

/** The section's locally mirrored condition (unsynced save), or null. Never throws. */
export async function loadConditionDraft(voucherId: string | number, sectionKey: string): Promise<StoredCondition | null> {
  try {
    const raw = await idbStorage.getItem(mirrorKey(voucherId, sectionKey));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredCondition> | null;
    return parsed && parsed.payload && typeof parsed.savedAt === 'number'
      ? { payload: parsed.payload, savedAt: parsed.savedAt }
      : null;
  } catch (error) {
    console.error('[vehicle-condition] unreadable local draft:', error);
    return null;
  }
}

async function put<T>(voucherId: string | number, sectionKey: string, payload: ConditionPayload, adoptExistingId: boolean) {
  return submitOrQueue<ConditionSaveResponse<T>>({
    id: conditionQueueId(voucherId, sectionKey),
    url: `/api/mobile/voucher-forms/${voucherId}/conditions/${encodeURIComponent(sectionKey)}`,
    method: 'PUT',
    body: payload,
    kind: VEHICLE_CONDITION_KIND,
    conflictOn409: true,
    ...(adoptExistingId ? { adoptExistingIdOnce: true } : {}),
  });
}

export interface SaveConditionOptions {
  /**
   * On 409 ID_CONFLICT, adopt the server's existing condition id and save over
   * it (live here, and once on queued replay). Default true. Pass false for a
   * save that must never take over another device's record — the conflict is
   * then returned (live) or set aside for /m/sync (queued).
   */
  adoptExistingId?: boolean;
}

export async function saveConditionOrQueue<T = unknown>(
  voucherId: string | number,
  sectionKey: string,
  payload: ConditionPayload,
  options: SaveConditionOptions = {},
): Promise<ConditionSaveResult<T>> {
  const adoptExistingId = options.adoptExistingId ?? true;
  await idbStorage.setItem(mirrorKey(voucherId, sectionKey), JSON.stringify({ payload, savedAt: Date.now() }));
  let body = payload;
  let outcome = await put<T>(voucherId, sectionKey, body, adoptExistingId);
  // The section already has a condition under another id (second device) — adopt it once.
  if (adoptExistingId && outcome.status === 'conflict' && outcome.code === 'ID_CONFLICT' && outcome.existingId) {
    body = { ...payload, id: outcome.existingId };
    await idbStorage.setItem(mirrorKey(voucherId, sectionKey), JSON.stringify({ payload: body, savedAt: Date.now() }));
    outcome = await put<T>(voucherId, sectionKey, body, adoptExistingId);
  }
  if (outcome.status === 'sent') {
    await idbStorage.removeItem(mirrorKey(voucherId, sectionKey));
    return { status: 'saved', data: outcome.data };
  }
  if (outcome.status === 'queued') return { status: 'queued' };
  await idbStorage.removeItem(mirrorKey(voucherId, sectionKey));
  if (outcome.code === 'SECTION_LOCKED') return { status: 'locked' };
  return { status: 'conflict', ...(outcome.code ? { code: outcome.code } : {}) };
}
