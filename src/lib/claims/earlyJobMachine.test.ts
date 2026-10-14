import { describe, it, expect } from 'vitest';
import {
  autoTagDecision,
  earlyVisitSeq,
  reasonRequired,
  trafficTransition,
  type AutoTagFacts,
  type TransitionFacts,
} from './earlyJobMachine';

const facts = (over: Partial<AutoTagFacts> = {}): AutoTagFacts => ({
  jobTime: '08:45', timeSlot: '0930', status: 'PENDING', earlyJob: null, source: null, anyVisitStarted: false, ...over,
});

describe('autoTagDecision (D3, R1)', () => {
  it('tags a job saved with Job Time up to 09:15', () => {
    expect(autoTagDecision(facts())).toBe('TAG');
    expect(autoTagDecision(facts({ jobTime: '09:15', earlyJob: false, source: 'AUTO' }))).toBe('TAG');
  });

  it('leaves a later or blank Job Time alone (Q2)', () => {
    expect(autoTagDecision(facts({ jobTime: '09:30' }))).toBeNull();
    expect(autoTagDecision(facts({ jobTime: null }))).toBeNull();
  });

  it('untags a tagged job whose Job Time moved past 09:15 or that was cancelled', () => {
    expect(autoTagDecision(facts({ jobTime: '10:00', earlyJob: true, source: 'AUTO' }))).toBe('UNTAG');
    expect(autoTagDecision(facts({ status: 'CANCELLED', earlyJob: true, source: 'AUTO' }))).toBe('UNTAG');
  });

  it("never overrides Traffic's explicit untag", () => {
    expect(autoTagDecision(facts({ earlyJob: false, source: 'TRAFFIC' }))).toBeNull();
  });

  it('untags a cancelled or failed job even after a visit started (R6)', () => {
    for (const status of ['CANCELLED', 'FAILED']) {
      expect(autoTagDecision(facts({ status, earlyJob: true, source: 'AUTO', anyVisitStarted: true }))).toBe('UNTAG');
    }
    expect(autoTagDecision(facts({ status: 'COMPLETED', earlyJob: true, source: 'AUTO', anyVisitStarted: true }))).toBeNull();
  });

  it('does nothing once any visit has started', () => {
    expect(autoTagDecision(facts({ anyVisitStarted: true }))).toBeNull();
    expect(autoTagDecision(facts({ jobTime: '10:00', earlyJob: true, anyVisitStarted: true }))).toBeNull();
  });

  it('does not tag before 06:00', () => {
    expect(autoTagDecision(facts({ jobTime: '03:00' }))).toBeNull();
  });

  it('never tags the recovery lane (SRT, not CCR)', () => {
    expect(autoTagDecision(facts({ timeSlot: 'BREAKDOWN' }))).toBeNull();
  });

  it('is a no-op when the job is already in the right state', () => {
    expect(autoTagDecision(facts({ earlyJob: true, source: 'AUTO' }))).toBeNull();
  });
});

const tf = (over: Partial<TransitionFacts> = {}): TransitionFacts => ({
  departedAt: null, startedAt: null, jobDate: '2026-10-14', jobTime: '08:00', timeSlot: '0930', status: 'PENDING', ...over,
});
const sgIso = (hhmm: string) => new Date(`2026-10-14T${hhmm}:00+08:00`).toISOString();

describe('trafficTransition', () => {
  it('untags any tagged state', () => {
    for (const from of ['SCHEDULED', 'ON_TIME', 'LATE', 'RESTORED'] as const) {
      expect(trafficTransition(from, 'UNTAG', tf())).toEqual({ ok: true, to: 'UNTAGGED', log: 'UNTAGGED' });
    }
    expect(trafficTransition('UNTAGGED', 'UNTAG', tf()).ok).toBe(false);
  });

  it('restores only a LATE job', () => {
    expect(trafficTransition('LATE', 'RESTORE', tf())).toEqual({ ok: true, to: 'RESTORED', log: 'RESTORED' });
    expect(trafficTransition('SCHEDULED', 'RESTORE', tf()).ok).toBe(false);
  });

  it('re-tags back to SCHEDULED when nobody departed or started yet', () => {
    expect(trafficTransition('UNTAGGED', 'RETAG', tf())).toEqual({ ok: true, to: 'SCHEDULED', log: 'TAGGED' });
  });

  it('re-tags from the facts once the visit moved', () => {
    expect(trafficTransition('UNTAGGED', 'RETAG', tf({ departedAt: sgIso('08:10') }))).toEqual({ ok: true, to: 'ON_TIME', log: 'ON_TIME' });
    expect(trafficTransition('UNTAGGED', 'RETAG', tf({ departedAt: sgIso('08:40') }))).toEqual({ ok: true, to: 'LATE', log: 'LATE' });
    expect(trafficTransition('UNTAGGED', 'RETAG', tf({ startedAt: sgIso('08:05') }))).toEqual({ ok: true, to: 'LATE', log: 'LATE' });
  });

  it('refuses to re-tag with the same eligibility as auto-tag', () => {
    const no = (over: Partial<TransitionFacts>) => trafficTransition('UNTAGGED', 'RETAG', tf(over));
    expect(no({ jobTime: '09:30' })).toEqual({ ok: false, error: 'Job Time after 09:15' });
    expect(no({ jobTime: '03:00' })).toEqual({ ok: false, error: 'Job Time before 06:00' });
    expect(no({ jobTime: null })).toEqual({ ok: false, error: 'Job Time is blank' });
    expect(no({ timeSlot: 'BREAKDOWN' })).toEqual({ ok: false, error: 'Recovery jobs cannot be tagged Early Job' });
    expect(no({ status: 'CANCELLED' })).toEqual({ ok: false, error: 'Job is cancelled or closed' });
  });

  it('refuses to re-tag a job already tagged', () => {
    expect(trafficTransition('SCHEDULED', 'RETAG', tf()).ok).toBe(false);
  });

  it('treats an invalid departedAt as no Depart', () => {
    expect(trafficTransition('UNTAGGED', 'RETAG', tf({ departedAt: 'garbage' }))).toEqual({ ok: true, to: 'SCHEDULED', log: 'TAGGED' });
  });
});

describe('reasonRequired', () => {
  it('asks for a reason to restore, and to untag after a Depart outcome', () => {
    expect(reasonRequired('LATE', 'RESTORE')).toBe(true);
    expect(reasonRequired('ON_TIME', 'UNTAG')).toBe(true);
    expect(reasonRequired('LATE', 'UNTAG')).toBe(true);
    expect(reasonRequired('RESTORED', 'UNTAG')).toBe(true);
  });

  it('lets the office untag a scheduled job or re-tag without one', () => {
    expect(reasonRequired('SCHEDULED', 'UNTAG')).toBe(false);
    expect(reasonRequired('UNTAGGED', 'RETAG')).toBe(false);
  });
});

const pair = (seq: number, scope = 'Servicing') => ({ seq, workshop: 'GBS', scope });

describe('earlyVisitSeq (Q1)', () => {
  it('is the lowest real visit on a detailing job', () => {
    expect(earlyVisitSeq([pair(2), pair(1)], 'DTL0000412', '0930')).toBe(1);
    expect(earlyVisitSeq([{ seq: 1, workshop: '', scope: '' }, pair(2)], 'DTL1', '0930')).toBe(2);
  });

  it('skips the SRT recovery leg on a recovery job', () => {
    expect(earlyVisitSeq([pair(1), pair(2)], 'CRSR0000065', '0930')).toBe(2);
    expect(earlyVisitSeq([pair(1)], 'CRSR0000065', '0930')).toBeNull();
  });

  it('is null without visits', () => {
    expect(earlyVisitSeq([], 'DTL1', '0930')).toBeNull();
  });
});
