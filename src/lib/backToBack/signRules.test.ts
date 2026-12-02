import { describe, expect, it } from 'vitest';
import { signGate, type GateResult } from '@/lib/jobMarking/signGates';
import type { JobFacts } from '@/lib/jobMarking/jobVoucher';
import {
  B_JOB_GATE_KEY,
  backToBackLinksOf,
  backToBackRoleOf,
  NO_BACK_TO_BACK_LINKS,
  waivedStageKeys,
  withBJobStage,
  withWaivedStages,
} from './signRules';

const OPEN: GateResult = { missing: [], unknown: false, reason: null };
const SOURCE = { parentJobId: null, bJobId: 'job-B' };
const B_JOB = { parentJobId: 'job-R', bJobId: null };

const B_FACTS: JobFacts = {
  isOpenRental: false,
  replacementVehicle: 'SLA1111A',
  replacementDecision: 'NEEDED',
  status: 'WORKSHOP',
  visit: { collected: true, delivered: false, returned: false, rentalLeg: null },
  returnStagesOpen: false,
};

describe('backToBackLinksOf / backToBackRoleOf', () => {
  it('reads the card ids (blank = none) and names a role', () => {
    expect(backToBackLinksOf({ backToBackBJobId: ' job-B ' })).toEqual(SOURCE);
    expect(backToBackLinksOf({ backToBackParentJobId: 'job-R', backToBackBJobId: '' })).toEqual(B_JOB);
    expect(backToBackLinksOf(null)).toEqual(NO_BACK_TO_BACK_LINKS);
    expect(backToBackRoleOf(SOURCE)).toBe('source');
    expect(backToBackRoleOf(B_JOB)).toBe('b-job');
    expect(backToBackRoleOf(NO_BACK_TO_BACK_LINKS)).toBeNull();
  });

  it('a chained job (B job that did its own Back-To-Back) keeps both links', () => {
    const chained = backToBackLinksOf({ backToBackParentJobId: 'job-R', backToBackBJobId: 'job-C' });
    expect(chained).toEqual({ parentJobId: 'job-R', bJobId: 'job-C' });
    expect(waivedStageKeys(chained).has('repl-out')).toBe(true);
    expect(withBJobStage('submit', OPEN, chained, 'unsigned').reason).toBe('Vehicle B · In not signed');
  });
});

describe('waived stages (B job: Replacement · Out)', () => {
  it('only a B job waives Replacement · Out', () => {
    expect([...waivedStageKeys(B_JOB)]).toEqual(['repl-out']);
    expect(waivedStageKeys(SOURCE).size).toBe(0);
    expect(waivedStageKeys(NO_BACK_TO_BACK_LINKS).size).toBe(0);
  });

  it('B job Submit is not refused for Replacement · Out; Customer car · In still is', () => {
    const stageState = { 'cust-in': 'unsigned', 'repl-out': 'unsigned' } as const;
    const input = { kind: 'exchange' as const, job: B_FACTS, replacementKept: false, rentalLeg: null };
    expect(signGate('submit', { ...input, stageState }).reason).toBe('Sign on the voucher first: Customer car · In, Replacement · Out');
    const waived = signGate('submit', { ...input, stageState: withWaivedStages(stageState, B_JOB) });
    expect(waived.reason).toBe('Customer car · In not signed');
    expect(waived.missing.map((s) => s.sectionKey)).toEqual(['cust-in']);
  });

  it('a normal job keeps every stage (input not mutated)', () => {
    const stageState = { 'repl-out': 'unsigned' } as const;
    expect(withWaivedStages(stageState, NO_BACK_TO_BACK_LINKS)).toEqual(stageState);
    expect(withWaivedStages(stageState, B_JOB)).toEqual({ 'repl-out': 'signed' });
    expect(stageState['repl-out']).toBe('unsigned');
  });
});

describe('withBJobStage (R Submit needs Vehicle B · In)', () => {
  it('unsigned → missing with its own key and the plain reason', () => {
    const gate = withBJobStage('submit', OPEN, SOURCE, 'unsigned');
    expect(gate.missing).toEqual([{ sectionKey: B_JOB_GATE_KEY, label: 'Vehicle B · In' }]);
    expect(gate.reason).toBe('Vehicle B · In not signed');
    expect(B_JOB_GATE_KEY).not.toBe('cust-in');
  });

  it('joins R’s own missing stages', () => {
    const own: GateResult = { missing: [{ sectionKey: 'cust-out', label: 'Customer car · Out' }], unknown: false, reason: 'Customer car · Out not signed' };
    expect(withBJobStage('submit', own, SOURCE, 'unsigned').reason).toBe('Sign on the voucher first: Customer car · Out, Vehicle B · In');
  });

  it('signed passes; unknown never blocks (soft notice)', () => {
    expect(withBJobStage('submit', OPEN, SOURCE, 'signed')).toBe(OPEN);
    expect(withBJobStage('submit', OPEN, SOURCE, 'unknown')).toEqual({ ...OPEN, unknown: true });
  });

  it('other presses and jobs without a B job are unchanged', () => {
    expect(withBJobStage('return', OPEN, SOURCE, 'unsigned')).toBe(OPEN);
    expect(withBJobStage('collected', OPEN, SOURCE, 'unsigned')).toBe(OPEN);
    expect(withBJobStage('submit', OPEN, NO_BACK_TO_BACK_LINKS, 'unsigned')).toBe(OPEN);
    expect(withBJobStage('submit', OPEN, B_JOB, 'unsigned')).toBe(OPEN);
  });
});
