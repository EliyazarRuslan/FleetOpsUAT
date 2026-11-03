// Unsent signature PNGs / signs / condition drafts survive logout on purpose
// (auth.tsx) — this proves another user on the same device can neither see,
// retry nor send them.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const owner = vi.hoisted(() => ({ id: 'user-a' }));
vi.mock('@/lib/mobile/sessionOwner', () => ({
  currentOwnerId: () => owner.id,
  ownerFromToken: (t: string | null) => t,
  ownerScopedKey: (k: string) => `${owner.id}:${k}`,
}));

import { clearQueue, enqueue, flushQueue, listQueued, retryQueued } from './queue';
import { idbStorage } from './idbStorage';
import { loadConditionDraft } from './vehicleCondition';

const sign = {
  id: 'user-a:voucher-sign:cs-1', url: '/api/mobile/voucher-forms/42/sign', method: 'POST',
  body: { slotKey: 'open-hirer', name: 'Tan', clientSignatureId: 'cs-1', signatureClientPhotoId: 'png-1' },
  kind: 'voucher-sign', createdAt: 1, conflictOn409: true, failed: true,
};

beforeEach(async () => {
  owner.id = 'user-a';
  await clearQueue('user-a');
  await clearQueue('user-b');
});
afterEach(() => vi.restoreAllMocks());

describe('owner scoping of kept offline data', () => {
  it('user B cannot list, retry or send user A’s queued signature', async () => {
    await enqueue({ ...sign, failed: undefined });
    await idbStorage.setItem('user-a:condition-draft:42:close', JSON.stringify({ payload: { id: 'c' }, savedAt: 1 }));

    owner.id = 'user-b';
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    expect(await listQueued('user-b')).toEqual([]);
    await flushQueue(() => 'user-b');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await retryQueued(sign.id, 'user-b')).toBe('missing');
    expect(await loadConditionDraft(42, 'close')).toBeNull();

    owner.id = 'user-a';
    expect((await listQueued('user-a')).map((i) => i.id)).toEqual([sign.id]);
    expect(await loadConditionDraft(42, 'close')).toEqual({ payload: { id: 'c' }, savedAt: 1 });
  });
});
