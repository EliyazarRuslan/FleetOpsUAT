import { describe, expect, it } from 'vitest';
import type { QueuedItem } from '@/lib/offline/queue';
import { deriveReceiptView, liveEvidence, liveWorkState, trackedIds, type CompletionReceipt, type LiveQueue } from './receipt';

const NOW = 1_800_000_000_000;

const base = (over: Partial<CompletionReceipt> = {}): CompletionReceipt => ({
  title: 'Recovery Form',
  plate: 'SGP1234A',
  jobRef: 'DT100',
  visit: { index: 2, total: 3 },
  submittedAt: NOW - 1000,
  work: 'submitted',
  queueId: 'rep-1',
  evidence: { received: 4, onPhone: 0, needsRetry: 0, lost: 0 },
  evidenceMatch: [{ field: 'jobId', value: 'J1' }],
  job: { completed: false },
  claim: null,
  showOn: '/m/assignments',
  ...over,
});

const empty: LiveQueue = { items: [], seen: new Set(), now: NOW };

const photo = (id: string, over: Partial<QueuedItem> = {}): QueuedItem => ({
  id,
  url: '/api/mobile/photos',
  method: 'POST',
  kind: 'mobile-photo',
  createdAt: NOW - 500,
  body: { blob: new Blob(['x']), fields: { jobId: 'J1', clientPhotoId: id } },
  ...over,
});

const report = (over: Partial<QueuedItem> = {}): QueuedItem => ({
  id: 'rep-1',
  url: '/api/mobile/detailing-reports',
  method: 'POST',
  kind: 'detailing-report',
  createdAt: NOW - 500,
  body: {},
  ...over,
});

const line = (view: ReturnType<typeof deriveReceiptView>, key: string) => view.lines.find((l) => l.key === key);

describe('receipt wording — server-confirmed', () => {
  it('headline "Submitted", every photo received, confirmed, identity lines present', () => {
    const view = deriveReceiptView(base(), empty);
    expect(view.headline.label).toBe('Submitted');
    expect(view.confirmed).toBe(true);
    expect(view.note).toBeNull();
    expect(line(view, 'vehicle')?.value).toBe('SGP1234A');
    expect(line(view, 'job')?.value).toBe('Job DT100 · Visit 2 of 3');
    expect(line(view, 'time')?.label).toBe('Submitted');
    expect(line(view, 'evidence')?.value).toBe('4 received');
    expect(line(view, 'evidence')?.word?.label).toBe('All received');
    expect(view.actions).toEqual([]);
  });

  it('a visit done does not imply the job closed', () => {
    const view = deriveReceiptView(base(), empty);
    expect(line(view, 'visit-state')?.word?.label).toBe('Your visit is done');
    expect(line(view, 'visit-state')?.value).toMatch(/job stays open/i);
    expect(view.lines.map((l) => l.word?.label)).not.toContain('Job completed');
  });

  it('"Job completed" only when the server said the whole job closed', () => {
    const view = deriveReceiptView(base({ job: { completed: true } }), empty);
    expect(line(view, 'visit-state')?.word?.label).toBe('Job completed');
  });
});

describe('receipt wording — queued / offline', () => {
  const queued = base({ work: 'saved-on-phone', evidence: { received: 1, onPhone: 2, needsRetry: 0, lost: 0 } });

  it('says "Saved on this phone — waiting to send", never submitted or completed', () => {
    const view = deriveReceiptView(queued, { ...empty, items: [report()] });
    expect(view.headline.label).toBe('Saved on this phone — waiting to send');
    expect(view.confirmed).toBe(false);
    expect(line(view, 'time')?.label).toBe('Saved');
    expect(line(view, 'visit-state')?.word?.label).toBe('Saved on this phone');
    const text = [view.headline.label, ...view.lines.map((l) => `${l.word?.label ?? ''} ${l.value}`)].join(' ');
    expect(text).not.toMatch(/submitted|completed|visit is done/i);
    expect(view.actions).toContainEqual({ label: 'Open Sync', href: '/m/sync' });
  });

  it('before the queue snapshot catches up, falls back to the at-submit evidence', () => {
    const view = deriveReceiptView(queued, empty);
    expect(line(view, 'evidence')?.value).toBe('1 received · 2 on this phone');
  });

  it('a set-aside report reads "Not sent — needs retry"', () => {
    const view = deriveReceiptView(queued, { ...empty, items: [report({ failed: true, lastStatus: 409 })] });
    expect(view.headline.label).toBe('Not sent — needs retry');
  });

  it('once the queued report is seen and then drains, it becomes "Submitted"', () => {
    const live = { items: [], seen: new Set(['rep-1']), now: NOW };
    expect(liveWorkState(queued, live)).toBe('submitted');
    expect(liveWorkState(queued, empty)).toBe('saved-on-phone');
  });
});

describe('receipt wording — partial (report sent, photos still on the phone)', () => {
  const partial = base({ evidence: { received: 2, onPhone: 2, needsRetry: 1, lost: 0 } });

  it('headline stays "Submitted" but the note and evidence line say what is still on the phone', () => {
    const items = [photo('p1'), photo('p2', { claimedUntil: NOW + 5000 }), photo('p3', { failed: true, lastStatus: 413 })];
    const view = deriveReceiptView(partial, { items, seen: new Set(trackedIds(partial, items)), now: NOW });
    expect(view.headline.label).toBe('Submitted');
    expect(view.confirmed).toBe(false);
    expect(line(view, 'evidence')?.value).toBe('2 received · 1 uploading · 1 on this phone · 1 needs retry');
    expect(line(view, 'evidence')?.word?.label).toBe('Needs retry');
    expect(view.note).toMatch(/open Sync/);
    expect(view.actions).toContainEqual({ label: 'Open Sync', href: '/m/sync' });
  });

  it('photos seen in the queue and since drained count as received', () => {
    const live = { items: [photo('p3', { failed: true })], seen: new Set(['p1', 'p2', 'p3']), now: NOW };
    expect(liveEvidence(partial, live)).toMatchObject({ received: 4, onPhone: 0, uploading: 0, needsRetry: 1 });
  });

  it('only on-phone photos left: the note says they send automatically', () => {
    const items = [photo('p1')];
    const view = deriveReceiptView(base(), { items, seen: new Set(['p1']), now: NOW });
    expect(view.note).toBe('1 photo still on this phone — they send automatically.');
  });

  it('an online-only flow that dropped photos says they were not received', () => {
    const view = deriveReceiptView(base({ evidence: { received: 1, onPhone: 0, needsRetry: 0, lost: 2 }, job: null }), empty);
    expect(line(view, 'evidence')?.value).toBe('1 received · 2 not received');
    expect(line(view, 'evidence')?.word?.label).toBe('Not received');
    expect(view.confirmed).toBe(false);
    expect(line(view, 'visit-state')).toBeUndefined();
  });
});

describe('receipt wording — claims', () => {
  it('a sent claim is Submitted with approval separate — never Approved or Paid', () => {
    const view = deriveReceiptView(base({ claim: { amountSgd: 25 }, job: null }), empty);
    const claim = line(view, 'claim');
    expect(claim?.word?.label).toBe('Submitted');
    expect(claim?.value).toMatch(/Approval is separate/);
    expect(claim?.value).toMatch(/25\.00/);
    const all = view.lines.map((l) => `${l.word?.label ?? ''} ${l.value}`).join(' ');
    expect(all).not.toMatch(/approved\b|paid/i);
  });

  it('a queued claim is still on the phone', () => {
    const view = deriveReceiptView(base({ work: 'saved-on-phone', claim: { amountSgd: null }, job: null }), empty);
    expect(line(view, 'claim')?.word?.label).toBe('Saved on this phone');
  });
});

describe('receipt actions', () => {
  it('a receipt that stays on the form offers the way back', () => {
    const view = deriveReceiptView(base({ back: { label: 'Back to Jobs', href: '/m/assignments' } }), empty);
    expect(view.actions).toEqual([{ label: 'Back to Jobs', href: '/m/assignments' }]);
  });
});
