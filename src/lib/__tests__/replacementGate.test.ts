import { describe, it, expect } from 'vitest';
import {
  addsCcrAssignment,
  ccrAssignBlockReason,
  needsReplacementBeforeCcr,
  slaReplacementOwed,
  REPLACEMENT_REQUIRED_MESSAGE,
} from '../replacementGate';

describe('needsReplacementBeforeCcr', () => {
  it('blocks a YES decision with no plate yet', () => {
    expect(needsReplacementBeforeCcr('NEEDED', null)).toBe(true);
    expect(needsReplacementBeforeCcr('NEEDED', '   ')).toBe(true);
    expect(needsReplacementBeforeCcr('needed', '')).toBe(true);
  });

  it('clears once the replacement plate is on the job', () => {
    expect(needsReplacementBeforeCcr('NEEDED', 'SBA1234X')).toBe(false);
  });

  it('never blocks a NO or undecided job', () => {
    expect(needsReplacementBeforeCcr('NONE', null)).toBe(false);
    expect(needsReplacementBeforeCcr(null, null)).toBe(false);
    expect(needsReplacementBeforeCcr('', '')).toBe(false);
  });
});

describe('slaReplacementOwed', () => {
  it('alerts a Command Center job only when the CCE marked NEEDED and no plate', () => {
    expect(slaReplacementOwed({
      hasSourceJob: true, replacementDecision: 'NEEDED', replacementVehicle: null, reportSaysNeeded: false,
    })).toBe(true);
    expect(slaReplacementOwed({
      hasSourceJob: true, replacementDecision: 'NEEDED', replacementVehicle: 'SBA1', reportSaysNeeded: false,
    })).toBe(false);
    expect(slaReplacementOwed({
      hasSourceJob: true, replacementDecision: 'NONE', replacementVehicle: null, reportSaysNeeded: true,
    })).toBe(false);
    expect(slaReplacementOwed({
      hasSourceJob: true, replacementDecision: null, replacementVehicle: null, reportSaysNeeded: true,
    })).toBe(false);
  });

  it('alerts a standalone breakdown only when a report said replacement needed', () => {
    expect(slaReplacementOwed({
      hasSourceJob: false, replacementDecision: null, replacementVehicle: null, reportSaysNeeded: true,
    })).toBe(true);
    expect(slaReplacementOwed({
      hasSourceJob: false, replacementDecision: null, replacementVehicle: null, reportSaysNeeded: false,
    })).toBe(false);
  });
});

describe('ccrAssignBlockReason', () => {
  it('asks for the replacement vehicle when the decision was YES', () => {
    expect(ccrAssignBlockReason('NEEDED', null)).toBe(REPLACEMENT_REQUIRED_MESSAGE);
  });

  it('unblocks once the plate is assigned', () => {
    expect(ccrAssignBlockReason('NEEDED', 'SBA1234X')).toBeNull();
    expect(ccrAssignBlockReason(null, 'SBA1234X')).toBeNull();
  });

  it('unblocks a NO decision', () => {
    expect(ccrAssignBlockReason('NONE', null)).toBeNull();
  });

  it('keeps the pre-existing decide-first block while undecided', () => {
    expect(ccrAssignBlockReason(null, null)).toMatch(/Decide Replacement Yes\/No first/);
  });
});

describe('addsCcrAssignment', () => {
  const stored = [
    { seq: 1, workshop: 'Ubi', scope: 'Polish', ccr: 'Aisyah' },
    { seq: 2, workshop: 'Ubi', scope: 'Returning of Vehicle' },
  ];

  it('flags a CCR landing on a visit that had none', () => {
    const incoming = [
      { seq: 2, workshop: 'Ubi', scope: 'Returning of Vehicle', ccr: 'Bala' },
      { seq: 1, workshop: 'Ubi', scope: 'Polish', ccr: 'Aisyah' },
    ];
    expect(addsCcrAssignment(stored, incoming)).toBe(true);
  });

  it('flags a brand-new pair that arrives with a CCR', () => {
    const incoming = [...stored, { seq: 3, workshop: 'Kaki Bukit', scope: 'Wash', ccr: 'Chandra' }];
    expect(addsCcrAssignment(stored, incoming)).toBe(true);
  });

  it('ignores a plain text edit that keeps the existing assignment', () => {
    const incoming = [
      { seq: 1, workshop: 'Ubi', scope: 'Polish + wax', ccr: 'Aisyah' },
      { seq: 2, workshop: 'Ubi', scope: 'Returning of Vehicle' },
    ];
    // seq keeps the pair identity even though its scope text changed.
    expect(addsCcrAssignment(stored, incoming)).toBe(false);
  });

  it('ignores a rename of an already-assigned CCR', () => {
    const incoming = [
      { seq: 1, workshop: 'Ubi', scope: 'Polish', ccr: 'Aisyah Binte Yusof' },
      { seq: 2, workshop: 'Ubi', scope: 'Returning of Vehicle' },
    ];
    expect(addsCcrAssignment(stored, incoming)).toBe(false);
  });

  it('ignores clearing an assignment', () => {
    const incoming = [
      { seq: 1, workshop: 'Ubi', scope: 'Polish' },
      { seq: 2, workshop: 'Ubi', scope: 'Returning of Vehicle' },
    ];
    expect(addsCcrAssignment(stored, incoming)).toBe(false);
  });

  it('matches legacy seq-less pairs on their workshop/scope text', () => {
    const legacy = [{ workshop: 'Ubi', scope: 'Polish', ccr: 'Aisyah' }];
    expect(addsCcrAssignment(legacy, [{ workshop: 'ubi', scope: ' polish ', ccr: 'Aisyah' }])).toBe(false);
    expect(addsCcrAssignment(legacy, [{ workshop: 'Ubi', scope: 'Wash', ccr: 'Bala' }])).toBe(true);
  });
});
