import { describe, expect, it } from 'vitest';
import type { ConditionGate } from '../condition/conditionGate';
import { anyItemUploading, itemUploadGateKey, ITEM_PHOTO_UPLOADING_REASON, withItemUploadHold } from './itemUploadGate';
import type { ItemShot } from './useActionItemPhotos';

const shot = (state: ItemShot['state']): ItemShot => ({ clientPhotoId: 'x', previewUrl: 'blob:x', state });
const gate = (ready: boolean, reason: string | null = null): ConditionGate => ({ ready, reason, markId: null, progress: { filled: 0, total: 1 } });
const hold = gate(false, ITEM_PHOTO_UPLOADING_REASON);

describe('item upload gate', () => {
  it('is uploading only while a shot is mid-upload (queued, uploaded and refused shots do not hold)', () => {
    expect(anyItemUploading(new Map())).toBe(false);
    expect(anyItemUploading(new Map([[1, shot('waiting')], [2, shot('uploaded')], [3, shot('refused')]]))).toBe(false);
    expect(anyItemUploading(new Map([[1, shot('uploaded')], [3, shot('uploading')]]))).toBe(true);
  });

  it('has its own key, not a section key', () => {
    expect(itemUploadGateKey('7')).toBe('7:preopen:item-uploads');
  });

  it('a ready condition gate is held by an upload; a not-ready one keeps its own reason', () => {
    expect(withItemUploadHold(gate(true), hold)).toBe(hold);
    const notReady = gate(false, 'Take the walk-around photos');
    expect(withItemUploadHold(notReady, hold)).toBe(notReady);
    expect(withItemUploadHold(undefined, hold)).toBe(hold);
  });

  it('no upload: the condition gate is unchanged', () => {
    const ready = gate(true);
    expect(withItemUploadHold(ready, undefined)).toBe(ready);
    expect(withItemUploadHold(undefined, undefined)).toBeUndefined();
  });
});
