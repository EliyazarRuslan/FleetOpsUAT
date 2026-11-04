import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearQueue, enqueue, listQueued, updateQueued, type QueuedItem } from '@/lib/offline/queue';
import { dropRefusedSave, mileageRefusedItem, queuedFormPatch } from './queuedMileageRestore';

vi.mock('@/lib/mobile/sessionOwner', () => ({ currentOwnerId: () => 'test-owner', ownerFromToken: () => 'test-owner' }));

const ATTENTION = { code: 'MILEAGE_BELOW_SERVICE' as const, currentKm: 1200, floorKm: 45000 };

function item(over: Partial<QueuedItem>): QueuedItem {
  return { id: 'crid-1', url: '/api/mobile/detailing-reports', method: 'POST', body: {}, kind: 'detailing-report', createdAt: 1, ...over };
}

describe('mileageRefusedItem', () => {
  it('finds this form\'s mileage-refused Submit or Save, newest first', () => {
    const save = item({ id: 'crid-1:save', kind: 'detailing-save', createdAt: 1, failed: true, needsAttention: ATTENTION });
    const submit = item({ id: 'crid-1', createdAt: 2, failed: true, needsAttention: ATTENTION });
    expect(mileageRefusedItem([save, submit], 'crid-1')).toBe(submit);
    expect(mileageRefusedItem([save], 'crid-1')).toBe(save);
  });

  it('ignores other forms, items still waiting, and other refusals', () => {
    expect(mileageRefusedItem([item({ id: 'crid-2', failed: true, needsAttention: ATTENTION })], 'crid-1')).toBeNull();
    expect(mileageRefusedItem([item({ failed: true, lastStatus: 400 })], 'crid-1')).toBeNull();
    expect(mileageRefusedItem([item({})], 'crid-1')).toBeNull();
    expect(mileageRefusedItem([], '')).toBeNull();
  });
});

describe('dropRefusedSave', () => {
  beforeEach(async () => {
    await clearQueue();
  });

  it('drops a mileage-refused Save once the Submit went through — the report supersedes it', async () => {
    await enqueue(item({ id: 'crid-1:save', kind: 'detailing-save' }));
    await updateQueued('crid-1:save', (cur) => ({ ...cur, failed: true, needsAttention: ATTENTION }));
    await dropRefusedSave('crid-1');
    expect(await listQueued()).toEqual([]);
  });

  it('keeps a Save that is still waiting, or was refused for anything else', async () => {
    await enqueue(item({ id: 'crid-1:save', kind: 'detailing-save' }));
    await dropRefusedSave('crid-1');
    expect(await listQueued()).toHaveLength(1);
  });
});

describe('queuedFormPatch', () => {
  it('restores a queued Save from its full draft', () => {
    const patch = queuedFormPatch(
      item({
        kind: 'detailing-save',
        body: { remarks: 'r', draft: { remarks: 'draft remarks', actionTaken: 'towed', purposeOfDetail: ['Servicing', 'Other'], expensesJson: '[]' } },
      }),
    );
    expect(patch).toMatchObject({ remarks: 'draft remarks', actionTaken: 'towed', purposeOfDetail: ['Servicing', 'Other'], expenses: [] });
  });

  it('restores a queued Submit from the report fields (CSV job types split back)', () => {
    const patch = queuedFormPatch(
      item({ body: { remarks: 'left at gate', actionTaken: 'jump start', purposeOfDetail: 'Servicing,Other', vehicleOutcome: 'RETURNED', currentMileage: 1200 } }),
    );
    expect(patch).toMatchObject({ remarks: 'left at gate', actionTaken: 'jump start', purposeOfDetail: ['Servicing', 'Other'], vehicleOutcome: 'RETURNED' });
    expect(patch).not.toHaveProperty('currentMileage');
  });

  it('never lets a queued body repoint the form at another job', () => {
    const patch = queuedFormPatch(item({ body: { detailingJobId: 'other', dispatchId: 'd-9', remarks: 'x' } }));
    expect(patch).not.toHaveProperty('detailingJobId');
    expect(patch).not.toHaveProperty('dispatchId');
  });

  it('returns nothing for a malformed body', () => {
    expect(queuedFormPatch(item({ body: null }))).toEqual({});
    expect(queuedFormPatch(item({ kind: 'detailing-save', body: { draft: 'nope' } }))).toEqual({});
  });
});
