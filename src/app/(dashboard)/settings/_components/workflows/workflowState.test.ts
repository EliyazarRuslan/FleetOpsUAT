import { describe, expect, it } from 'vitest';
import { processState, publishLabel, statePatch, stateChanged } from './workflowState';

describe('processState', () => {
  it('is Active only when the process is both enabled and active', () => {
    expect(processState({ enabled: true, active: true })).toBe('ACTIVE');
    expect(processState({ enabled: true, active: false })).toBe('DRAFT');
    expect(processState({ enabled: false, active: true })).toBe('DRAFT');
    expect(processState({ enabled: false, active: false })).toBe('DRAFT');
  });
});

describe('statePatch', () => {
  it('publishing turns both flags on', () => {
    expect(statePatch('ACTIVE')).toEqual({ enabled: true, active: true });
  });
  it('back to draft only stops routing new work (in-flight instances still resolve)', () => {
    expect(statePatch('DRAFT')).toEqual({ active: false });
  });
});

describe('stateChanged', () => {
  it('compares the staged state with the saved one', () => {
    expect(stateChanged({ enabled: true, active: true }, 'ACTIVE')).toBe(false);
    expect(stateChanged({ enabled: true, active: false }, 'ACTIVE')).toBe(true);
    expect(stateChanged({ enabled: true, active: true }, null)).toBe(false);
  });
});

describe('publishLabel', () => {
  it('says Publish when the result is a live process', () => {
    expect(publishLabel('ACTIVE', 2)).toBe('Publish 2 changes');
    expect(publishLabel('ACTIVE', 1)).toBe('Publish 1 change');
  });
  it('says Save draft otherwise', () => {
    expect(publishLabel('DRAFT', 3)).toBe('Save draft (3 changes)');
  });
});
