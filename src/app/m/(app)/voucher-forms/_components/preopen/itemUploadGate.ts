'use client';

// Pre-open: an action-item photo still uploading holds the bodywork sign, as
// a walk-around shot does. Signing locks the bodywork condition and the server
// refuses any photo linked after that (SECTION_LOCKED), so a live upload still
// in flight when the sign landed would be lost (and the tile then locks).
// Queued shots are already covered: the sign waits for them in the queue.
//
// ActionItemPhotos publishes the hold through the condition-gate store under
// its own key (not a section key, so no section's progress ring counts it);
// the page applies it to the bodywork section's sign gate.
import { useEffect } from 'react';
import { clearConditionGate, gateKey, setConditionGate, type ConditionGate } from '../condition/conditionGate';
import { sectionAnchorId } from '../voucherLegs';
import type { ItemShots } from './useActionItemPhotos';

export const ITEM_PHOTO_UPLOADING_REASON = 'An action item photo is still uploading. Wait a moment before signing.';

const ITEMS_SECTION = 'action-items';

export const itemUploadGateKey = (voucherId: string | number): string => gateKey(voucherId, 'preopen:item-uploads');

const UPLOADING_GATE: ConditionGate = {
  ready: false,
  reason: ITEM_PHOTO_UPLOADING_REASON,
  markId: null,
  targetId: sectionAnchorId(ITEMS_SECTION),
  progress: { filled: 0, total: 1 },
};

/** True while any item shot is mid-upload (live send in flight). Pure. */
export const anyItemUploading = (shots: ItemShots): boolean => [...shots.values()].some((s) => s.state === 'uploading');

/** Publishes the hold while a shot uploads (and while editable); clears it otherwise and on unmount. */
export function usePublishItemUploads(voucherId: string, shots: ItemShots, editable: boolean): void {
  const key = itemUploadGateKey(voucherId);
  const uploading = editable && anyItemUploading(shots);
  useEffect(() => {
    if (uploading) setConditionGate(key, UPLOADING_GATE);
    else clearConditionGate(key);
  }, [key, uploading]);
  useEffect(() => () => clearConditionGate(key), [key]);
}

/**
 * The bodywork sign gate with the item-upload hold applied: a condition gate
 * that is not ready keeps its own reason; otherwise the hold (when present)
 * wins. Pure.
 */
export function withItemUploadHold(gate: ConditionGate | undefined, hold: ConditionGate | undefined): ConditionGate | undefined {
  if (!hold || (gate && !gate.ready)) return gate;
  return hold;
}
