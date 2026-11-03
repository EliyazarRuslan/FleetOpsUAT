import { describe, expect, it } from 'vitest';
import { countStagedSteps, stageStepPatch, withStagedPatch } from './stepStaging';
import type { WorkflowStep } from './useWorkflowAdmin';

const STEP: WorkflowStep = {
  id: 7,
  stepKey: 'cce_review',
  name: 'CCE review',
  sequence: 1,
  stepType: 'APPROVAL',
  requiresApproval: true,
  assigneeType: 'ROLE',
  assigneeRef: 'cce',
  onApproveStepKey: null,
  onRejectStepKey: null,
  terminalStatus: null,
};

describe('stageStepPatch', () => {
  it('stages changed fields per step', () => {
    const staged = stageStepPatch({}, STEP, { assigneeRef: 'ccr' });
    expect(staged).toEqual({ 7: { assigneeRef: 'ccr' } });
    expect(countStagedSteps(staged)).toBe(1);
  });

  it('merges later edits and drops fields set back to the saved value', () => {
    let staged = stageStepPatch({}, STEP, { assigneeRef: 'ccr', requiresApproval: false });
    staged = stageStepPatch(staged, STEP, { assigneeRef: 'cce' });
    expect(staged).toEqual({ 7: { requiresApproval: false } });
    staged = stageStepPatch(staged, STEP, { requiresApproval: true });
    expect(staged).toEqual({});
  });

  it('never mutates the input', () => {
    const staged = Object.freeze({});
    stageStepPatch(staged, STEP, { name: 'x' });
    expect(staged).toEqual({});
  });
});

describe('withStagedPatch', () => {
  it('shows the step as it will be saved', () => {
    expect(withStagedPatch(STEP, { 7: { assigneeRef: 'ccr' } }).assigneeRef).toBe('ccr');
    expect(withStagedPatch(STEP, {})).toBe(STEP);
  });
});
