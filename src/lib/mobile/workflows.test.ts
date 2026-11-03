import { describe, expect, it } from 'vitest';
import type { DetailingCard, MobileWorkshopPair } from './types';
import {
  breakdownWorkflow,
  currentVisitPair,
  detailingCardWorkflow,
  detailingVisitKind,
  detailingVisitWorkflow,
  progressSummary,
  recoveryWorkflow,
} from './workflows';

const pair = (over: Partial<MobileWorkshopPair> = {}): MobileWorkshopPair => ({
  workshop: 'WS',
  scope: 'Servicing',
  seq: 1,
  ccr: 'Me',
  completed: false,
  unsuccessful: false,
  mine: true,
  started: false,
  collected: false,
  returned: false,
  delivered: false,
  replacementKept: false,
  photos: [],
  ...over,
});

type CardFacts = Parameters<typeof detailingCardWorkflow>[0];
const card = (over: Partial<CardFacts> = {}): CardFacts => ({
  status: 'IN_PROGRESS',
  workshopPairs: [pair()],
  visitStarted: false,
  visitCollected: false,
  visitReturned: false,
  visitDelivered: false,
  ...over,
});

const labels = (wf: { steps: readonly { label: string }[] }) => wf.steps.map((s) => s.label);

describe('recoveryWorkflow', () => {
  it('Dispatched → On site → Recovered', () => {
    const wf = recoveryWorkflow('DISPATCHED');
    expect(wf && labels(wf)).toEqual(['Dispatched', 'On site', 'Recovered']);
    expect(wf).toMatchObject({ currentIndex: 0, complete: false });
  });

  it('tracks ONSITE and completes on RECOVERED', () => {
    expect(recoveryWorkflow('ONSITE')).toMatchObject({ currentIndex: 1, complete: false });
    expect(recoveryWorkflow('RECOVERED')).toMatchObject({ currentIndex: 2, complete: true });
  });

  it('null/unknown reads as Dispatched; cancelled has no progress', () => {
    expect(recoveryWorkflow(null)).toMatchObject({ currentIndex: 0 });
    expect(recoveryWorkflow('WEIRD')).toMatchObject({ currentIndex: 0 });
    expect(recoveryWorkflow('CANCELLED')).toBeNull();
  });
});

describe('breakdownWorkflow', () => {
  it('check in → fill report → submitted', () => {
    expect(labels(breakdownWorkflow({ checkedIn: false, submitted: false }))).toEqual([
      'Check in',
      'Fill report',
      'Submitted',
    ]);
    expect(breakdownWorkflow({ checkedIn: false, submitted: false }).currentIndex).toBe(0);
    expect(breakdownWorkflow({ checkedIn: true, submitted: false }).currentIndex).toBe(1);
    expect(breakdownWorkflow({ checkedIn: true, submitted: true }).complete).toBe(true);
  });
});

describe('detailingVisitWorkflow', () => {
  const none = { started: false, collected: false, returned: false, delivered: false };

  it('collection leg: start → collect → mark visit done (no job-closed wording)', () => {
    const wf = detailingVisitWorkflow('collection', none);
    expect(labels(wf)).toEqual(['Start', 'Collect', 'Mark visit done']);
    expect(labels(wf).join(' ').toLowerCase()).not.toContain('job');
    expect(detailingVisitWorkflow('collection', { ...none, started: true }).currentIndex).toBe(1);
    expect(detailingVisitWorkflow('collection', { ...none, started: true, collected: true }).currentIndex).toBe(2);
  });

  it('ready-return leg: start → collect → return → submit report', () => {
    const wf = detailingVisitWorkflow('ready-return', { ...none, started: true, collected: true });
    expect(labels(wf)).toEqual(['Start', 'Collect', 'Return', 'Submit report']);
    expect(wf.currentIndex).toBe(2);
    expect(detailingVisitWorkflow('ready-return', { ...none, started: true, collected: true, returned: true }).currentIndex).toBe(3);
  });

  it('open rental: start → deliver, complete once delivered', () => {
    expect(labels(detailingVisitWorkflow('open-rental', none))).toEqual(['Start', 'Deliver']);
    expect(detailingVisitWorkflow('open-rental', { ...none, started: true, delivered: true }).complete).toBe(true);
  });

  it('close rental: start → collect, complete once collected', () => {
    expect(labels(detailingVisitWorkflow('close-rental', none))).toEqual(['Start', 'Collect']);
    expect(detailingVisitWorkflow('close-rental', { ...none, started: true, collected: true }).complete).toBe(true);
  });
});

describe('detailingVisitKind / currentVisitPair', () => {
  it('current pair is the first open pair that is mine', () => {
    const pairs = [pair({ mine: false }), pair({ completed: true }), pair({ seq: 3, scope: 'Mine' })];
    expect(currentVisitPair(pairs)?.scope).toBe('Mine');
    expect(currentVisitPair(undefined)).toBeNull();
  });

  it('detects rental legs (open-close counts as open rental)', () => {
    expect(detailingVisitKind(card({ workshopPairs: [pair({ scope: 'Open Rental' })] }))).toBe('open-rental');
    expect(detailingVisitKind(card({ workshopPairs: [pair({ scope: 'Open-Close Rental' })] }))).toBe('open-rental');
    expect(detailingVisitKind(card({ workshopPairs: [pair({ scope: 'Close Rental' })] }))).toBe('close-rental');
  });

  it('READY_RETURN job → ready-return leg, else collection', () => {
    expect(detailingVisitKind(card({ status: 'READY_RETURN' }))).toBe('ready-return');
    expect(detailingVisitKind(card())).toBe('collection');
  });
});

describe('detailingCardWorkflow', () => {
  it('null when the caller has no open visit', () => {
    expect(detailingCardWorkflow(card({ visitStarted: null }))).toBeNull();
  });

  it('reads the card milestones', () => {
    const wf = detailingCardWorkflow(card({ visitStarted: true, visitCollected: true }));
    expect(wf).toMatchObject({ currentIndex: 2, complete: false });
  });

  it('works on a full DetailingCard shape', () => {
    const full = { ...card({ visitStarted: true }), type: 'DETAILING' } as unknown as DetailingCard;
    expect(detailingCardWorkflow(full)?.currentIndex).toBe(1);
  });
});

describe('progressSummary', () => {
  it('names the current step in text', () => {
    expect(progressSummary(recoveryWorkflow('ONSITE')!)).toBe('Step 2 of 3: On site');
    expect(progressSummary(recoveryWorkflow('RECOVERED')!)).toBe('All 3 steps done');
  });
});

describe('recovery visit on the Recovery Form', () => {
  it('is its own sequence when the form says the visit is recovery work', () => {
    expect(detailingVisitKind(card(), true)).toBe('recovery');
    const wf = detailingCardWorkflow(card({ visitStarted: true }), { recoveryVisit: true })!;
    expect(wf.steps.map((s) => s.label)).toEqual(['Start', 'Fill Recovery Form', 'Submit report']);
    expect(progressSummary(wf)).toBe('Step 2 of 3: Fill Recovery Form');
  });

  it('a rental leg still wins over the recovery flag', () => {
    const rental = card({ workshopPairs: [pair({ scope: 'Open Rental' })] });
    expect(detailingVisitKind(rental, true)).toBe(detailingVisitKind(rental));
  });

  it('stays the collection flow without the flag (job cards are unchanged)', () => {
    expect(detailingVisitKind(card())).toBe('collection');
  });
});
