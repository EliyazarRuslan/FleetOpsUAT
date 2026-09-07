// src/lib/offline/queueDescribe.test.ts
import { describe, expect, it } from 'vitest';
import type { QueuedItem } from './queue';
import { describeQueuedItem, queuedAssignmentKeys, queuedItemState } from './queueDescribe';

const base = { url: '/x', method: 'POST', createdAt: 1 } as const;

describe('describeQueuedItem', () => {
  it('labels a breakdown report with its plate and job', () => {
    const d = describeQueuedItem({
      ...base,
      id: 'r1',
      kind: 'breakdown-report',
      body: { assignmentId: 'job-1', vehicleNumber: 'SKA1234A' },
    } as QueuedItem);
    expect(d.label).toBe('Breakdown report');
    expect(d.target).toBe('SKA1234A · job job-1');
  });

  it('labels a detailing save from its url', () => {
    const d = describeQueuedItem({
      ...base,
      id: 's1',
      kind: 'detailing-save',
      url: '/api/mobile/assignments/J9/save',
      body: { vehicleNumber: 'SKB1' },
    } as QueuedItem);
    expect(d.label).toBe('Detailing save');
    expect(d.target).toBe('SKB1 · job J9');
  });

  it('labels a claim with category and amount', () => {
    const d = describeQueuedItem({
      ...base,
      id: 'c1',
      kind: 'customer-claim',
      body: { category: 'PARKING', amount: 12.5 },
    } as QueuedItem);
    expect(d.label).toBe('Customer claim');
    expect(d.target).toBe('PARKING · $12.50');
  });

  it('labels a photo by file name and plate', () => {
    const d = describeQueuedItem({
      ...base,
      id: 'p1',
      kind: 'mobile-photo',
      body: { blob: new Blob(), fileName: 'p.jpg', fields: { vehicleNumber: 'SKA1' } },
    } as QueuedItem);
    expect(d.label).toBe('Photo');
    expect(d.target).toBe('p.jpg · SKA1');
  });

  it('falls back to the kind for unknown kinds', () => {
    expect(
      describeQueuedItem({ ...base, id: 'z', kind: 'something-new', body: {} } as QueuedItem),
    ).toEqual({ label: 'something-new', target: '' });
  });
});

describe('queuedItemState', () => {
  it('is "failed" when set aside, "retrying" after attempts, else "waiting"', () => {
    expect(
      queuedItemState({ ...base, id: 'a', kind: 'k', body: {}, failed: true } as QueuedItem),
    ).toBe('failed');
    expect(
      queuedItemState({ ...base, id: 'a', kind: 'k', body: {}, attempts: 2 } as QueuedItem),
    ).toBe('retrying');
    expect(queuedItemState({ ...base, id: 'a', kind: 'k', body: {} } as QueuedItem)).toBe(
      'waiting',
    );
  });
});

describe('queuedAssignmentKeys', () => {
  it('collects assignment ids from breakdown bodies, save urls and detailing bodies', () => {
    const keys = queuedAssignmentKeys([
      { ...base, id: '1', kind: 'breakdown-report', body: { assignmentId: 'A' } },
      { ...base, id: '2', kind: 'detailing-save', url: '/api/mobile/assignments/B/save', body: {} },
      { ...base, id: '3', kind: 'detailing-report', body: { dispatchId: 'C', detailingJobId: 'D' } },
      { ...base, id: '4', kind: 'customer-claim', body: {} },
    ] as QueuedItem[]);
    expect([...keys].sort()).toEqual(['A', 'B', 'C', 'D']);
  });
});
