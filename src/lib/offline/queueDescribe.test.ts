// src/lib/offline/queueDescribe.test.ts
import { describe, expect, it } from 'vitest';
import type { QueuedItem } from './queue';
import { describeQueuedItem, queuedAssignmentKeys, queuedItemState } from './queueDescribe';

const base = { url: '/x', method: 'POST', createdAt: 1 } as const;

describe('describeQueuedItem', () => {
  it('labels a breakdown report by its job (real payload has no vehicleNumber)', () => {
    // Real shape from useBreakdownReport.ts: { assignmentId, clientReportId,
    // summary, severity, reportedAt, photoIds, notes } — the plate only lives
    // JSON-stuffed inside `notes`, which we deliberately do not parse here.
    const d = describeQueuedItem({
      ...base,
      id: 'r1',
      kind: 'breakdown-report',
      body: {
        assignmentId: 'job-1',
        clientReportId: 'r1',
        summary: 'engine',
        severity: 'HIGH',
        reportedAt: '2026-01-01T00:00:00Z',
        photoIds: [],
        notes: JSON.stringify({ vehicleNumber: 'SKA1234A' }),
      },
    } as QueuedItem);
    expect(d.label).toBe('Breakdown report');
    expect(d.target).toBe('job job-1');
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

  it('decodes a percent-encoded job id from the url', () => {
    const d = describeQueuedItem({
      ...base,
      id: 's2',
      kind: 'detailing-save',
      url: '/api/mobile/assignments/JOB%2F9/save',
      body: {},
    } as QueuedItem);
    expect(d.target).toBe('job JOB/9');
  });

  it('falls back to the raw fragment when the url segment is not valid percent-encoding', () => {
    const d = describeQueuedItem({
      ...base,
      id: 's3',
      kind: 'detailing-save',
      url: '/api/mobile/assignments/%zz/save',
      body: {},
    } as QueuedItem);
    expect(d.target).toBe('job %zz');
  });

  it('labels a claim with category and amount, formatted as SGD', () => {
    const d = describeQueuedItem({
      ...base,
      id: 'c1',
      kind: 'customer-claim',
      body: { category: 'PARKING', amount: 12.5 },
    } as QueuedItem);
    expect(d.label).toBe('Customer claim');
    expect(d.target).toBe('PARKING · $12.50');
  });

  it('formats a large claim amount with thousands separators', () => {
    const d = describeQueuedItem({
      ...base,
      id: 'c2',
      kind: 'customer-claim',
      body: { category: 'DAMAGE', amount: 1234.5 },
    } as QueuedItem);
    expect(d.target).toBe('DAMAGE · $1,234.50');
  });

  it('labels a photo by file name, plate, and its capture time', () => {
    const createdAt = new Date('2026-01-01T14:02:00+08:00').getTime();
    const d = describeQueuedItem({
      ...base,
      id: 'p1',
      kind: 'mobile-photo',
      createdAt,
      body: { blob: new Blob(), fileName: 'p.jpg', fields: { vehicleNumber: 'SKA1' } },
    } as QueuedItem);
    expect(d.label).toBe('Photo');
    expect(d.target).toBe('p.jpg · SKA1 · 14:02');
  });

  it('includes the job id when a photo carries one, still ending with its capture time', () => {
    const createdAt = new Date('2026-01-01T14:02:00+08:00').getTime();
    const d = describeQueuedItem({
      ...base,
      id: 'p1b',
      kind: 'mobile-photo',
      createdAt,
      body: { blob: new Blob(), fileName: 'p.jpg', fields: { vehicleNumber: 'SKA1', jobId: 'J7' } },
    } as QueuedItem);
    expect(d.target).toBe('p.jpg · SKA1 · job J7 · 14:02');
  });

  it('distinguishes photos that share the same default filename and no other fields by their capture time (e.g. customer-claim photos)', () => {
    const first = describeQueuedItem({
      ...base,
      id: 'p3',
      kind: 'mobile-photo',
      createdAt: new Date('2026-01-01T14:02:00+08:00').getTime(),
      body: { blob: new Blob(), fileName: 'photo.jpg', fields: { clientClaimId: 'c1' } },
    } as QueuedItem);
    const second = describeQueuedItem({
      ...base,
      id: 'p4',
      kind: 'mobile-photo',
      createdAt: new Date('2026-01-01T14:05:00+08:00').getTime(),
      body: { blob: new Blob(), fileName: 'photo.jpg', fields: { clientClaimId: 'c1' } },
    } as QueuedItem);
    expect(first.target).toBe('photo.jpg · 14:02');
    expect(second.target).toBe('photo.jpg · 14:05');
    expect(first.target).not.toBe(second.target);
  });

  it('labels a voucher draft by its id from the url', () => {
    const d = describeQueuedItem({
      ...base,
      id: 'v1',
      kind: 'voucher-draft',
      method: 'PATCH',
      url: '/api/mobile/voucher-forms/7',
      body: { formData: {} },
    } as QueuedItem);
    expect(d.label).toBe('Voucher draft');
    expect(d.target).toBe('voucher 7');
  });

  it('labels a queued claim amendment (mobile Amend claim sheet)', () => {
    const d = describeQueuedItem({
      ...base,
      id: 'amend:r1:c1',
      kind: 'detailing-report-amend',
      url: '/api/mobile/detailing-reports/r1/amend',
      body: { numberOfDetail: 2, reason: 'customer added a car', clientReportId: 'c1' },
    } as QueuedItem);
    expect(d.label).toBe('Claim amendment');
  });

  it('labels an offline recovery job creation by plate and scope', () => {
    const d = describeQueuedItem({
      ...base,
      id: 'rc1',
      kind: 'recovery-create',
      url: '/api/mobile/recoveries',
      body: { vehicleNumber: 'SKA1234A', scope: 'Tow to workshop' },
    } as QueuedItem);
    expect(d.label).toBe('New recovery job');
    expect(d.target).toBe('SKA1234A · Tow to workshop');
  });

  it('falls back to the kind for unknown kinds', () => {
    expect(
      describeQueuedItem({ ...base, id: 'z', kind: 'something-new', body: {} } as QueuedItem),
    ).toEqual({ label: 'something-new', target: '' });
  });

  it('labels a queued check-in by its job (url-derived, body is empty)', () => {
    const d = describeQueuedItem({
      ...base,
      id: 'J9:check-in',
      kind: 'job-check-in',
      url: '/api/mobile/assignments/J9/check-in',
      body: {},
    } as QueuedItem);
    expect(d.label).toBe('Check-in');
    expect(d.target).toBe('job J9');
  });

  it('labels a queued Depart by its job', () => {
    const d = describeQueuedItem({
      ...base, id: 'J9:depart:1', kind: 'job-depart', url: '/api/mobile/assignments/J9/depart', body: { tappedAt: 'x' },
    } as QueuedItem);
    expect(d).toEqual({ label: 'Depart', target: 'job J9' });
  });

  it('labels a queued start by its job', () => {
    const d = describeQueuedItem({
      ...base,
      id: 'J9:start:0',
      kind: 'job-start',
      url: '/api/mobile/assignments/J9/start',
      body: {},
    } as QueuedItem);
    expect(d.label).toBe('Start job');
    expect(d.target).toBe('job J9');
  });
});

describe('queuedItemState', () => {
  it('is "failed" when set aside', () => {
    expect(
      queuedItemState({ ...base, id: 'a', kind: 'k', body: {}, failed: true } as QueuedItem),
    ).toBe('failed');
  });

  it('is "retrying" after a rejected/transient attempt', () => {
    expect(
      queuedItemState({
        ...base,
        id: 'a',
        kind: 'k',
        body: {},
        attempts: 2,
        lastStatus: 500,
      } as QueuedItem),
    ).toBe('retrying');
  });

  it('is "waiting" — not "retrying" — after a network failure (lastStatus 0): going offline is not a rejection', () => {
    expect(
      queuedItemState({
        ...base,
        id: 'a',
        kind: 'k',
        body: {},
        attempts: 1,
        lastStatus: 0,
      } as QueuedItem),
    ).toBe('waiting');
  });

  it('is "waiting" with no attempts yet', () => {
    expect(queuedItemState({ ...base, id: 'a', kind: 'k', body: {} } as QueuedItem)).toBe(
      'waiting',
    );
  });
});

describe('queuedAssignmentKeys', () => {
  it('collects assignment ids from breakdown bodies, save urls, detailing bodies and photo fields', () => {
    const keys = queuedAssignmentKeys([
      { ...base, id: '1', kind: 'breakdown-report', body: { assignmentId: 'A' } },
      { ...base, id: '2', kind: 'detailing-save', url: '/api/mobile/assignments/B/save', body: {} },
      { ...base, id: '3', kind: 'detailing-report', body: { dispatchId: 'C', detailingJobId: 'D' } },
      { ...base, id: '4', kind: 'customer-claim', body: {} },
      // Real shape from uploadDetailingPhotos.ts: the job id rides in body.fields.jobId.
      { ...base, id: '5', kind: 'mobile-photo', body: { fields: { jobId: 'E' } } },
    ] as QueuedItem[]);
    expect([...keys].sort()).toEqual(['A', 'B', 'C', 'D', 'E']);
  });

  it('drives the Pending-sync pill from a queued check-in / start (url only, no body id)', () => {
    const keys = queuedAssignmentKeys([
      { ...base, id: 'J9:check-in', kind: 'job-check-in', url: '/api/mobile/assignments/J9/check-in', body: {} } as QueuedItem,
      { ...base, id: 'J9:start', kind: 'job-start', url: '/api/mobile/assignments/J9/start', body: {} } as QueuedItem,
    ]);
    expect([...keys]).toEqual(['J9']);
  });
});

describe('describeQueuedItem — offline voucher signing', () => {
  it('labels signs and issue with their voucher', () => {
    const base = { method: 'POST', body: {}, createdAt: 1 };
    expect(describeQueuedItem({ ...base, id: 'a', url: '/api/mobile/voucher-forms/42/sign', kind: 'voucher-sign' }))
      .toEqual({ label: 'Voucher signature', target: 'voucher 42' });
    expect(describeQueuedItem({ ...base, id: 'b', url: '/api/mobile/voucher-forms/42/generate', kind: 'voucher-generate' }))
      .toEqual({ label: 'Issue voucher', target: 'voucher 42' });
    expect(describeQueuedItem({ ...base, id: 'c', url: '/api/mobile/voucher-forms/42/conditions/close', kind: 'vehicle-condition' }))
      .toEqual({ label: 'Vehicle condition', target: 'voucher 42 · close' });
  });
});

describe('describeQueuedItem — accident statements', () => {
  it('labels every accident queue kind in plain words', () => {
    const base = { id: 'i', url: '/api/mobile/accidents/cr-x', method: 'POST', body: {}, createdAt: 0 };
    expect(describeQueuedItem({ ...base, kind: 'accident-draft' }).label).toBe('Accident statement draft');
    expect(describeQueuedItem({ ...base, kind: 'accident-sign' }).label).toBe('Accident statement signature');
    expect(describeQueuedItem({ ...base, kind: 'accident-file' }).label).toBe('Accident photo');
  });
});

describe('describeQueuedItem — rental agreement', () => {
  const URL = '/api/mobile/assignments/JOB-1/agreement-signing';

  it('labels a queued sign with the signer and job, never the NRIC', () => {
    const d = describeQueuedItem({
      ...base, id: 's1', kind: 'agreement-sign', url: `${URL}/sign`,
      body: { signingId: 'sig1', name: 'Tan Ah Kow', nricLast4: '123A' },
    } as QueuedItem);
    expect(d).toEqual({ label: 'Agreement signature', target: 'Tan Ah Kow · job JOB-1' });
    expect(d.target).not.toContain('123A');
  });

  it('never shows the ID note of a no-NRIC sign', () => {
    const d = describeQueuedItem({
      ...base, id: 's2', kind: 'agreement-sign', url: '/api/mobile/assignments/JOB-1/agreement-signing/sign',
      body: { name: 'Tan', noNric: true, idNote: 'Passport K1234567' },
    } as QueuedItem);
    expect(d.target).toBe('Tan · job JOB-1');
  });

  it("labels a queued unable as Agreement — can't sign", () => {
    const d = describeQueuedItem({
      ...base, id: 'u1', kind: 'agreement-unable', url: `${URL}/unable`, body: { reason: 'customer_refused' },
    } as QueuedItem);
    expect(d).toEqual({ label: "Agreement — can't sign", target: 'job JOB-1' });
  });

  it('counts the job for the card queue state', () => {
    const item = { ...base, id: 's1', kind: 'agreement-sign', url: `${URL}/sign`, body: {} } as QueuedItem;
    expect(queuedAssignmentKeys([item]).has('JOB-1')).toBe(true);
  });
});
