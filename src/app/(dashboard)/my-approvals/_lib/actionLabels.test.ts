import { describe, expect, it } from 'vitest';
import { actionLabel, actionTone, historyActorName } from './actionLabels';

describe('actionLabel', () => {
  it('reads the workflow verbs as past-tense words', () => {
    expect(actionLabel('START')).toBe('Requested');
    expect(actionLabel('APPROVE')).toBe('Approved');
    expect(actionLabel('REJECT')).toBe('Rejected');
    expect(actionLabel('REASSIGN')).toBe('Reassigned');
    expect(actionLabel('DELEGATE')).toBe('Delegated');
    expect(actionLabel('CANCEL')).toBe('Cancelled');
    expect(actionLabel('ESCALATE')).toBe('Escalated');
  });
  it('sentence-cases an unknown action', () => {
    expect(actionLabel('SEND_BACK')).toBe('Send back');
  });
});

describe('actionTone', () => {
  it('colours decisions', () => {
    expect(actionTone('APPROVE')).toBe('success');
    expect(actionTone('REJECT')).toBe('danger');
    expect(actionTone('ESCALATE')).toBe('warning');
    expect(actionTone('START')).toBe('info');
    expect(actionTone('OTHER')).toBe('neutral');
  });
});

describe('historyActorName', () => {
  it('uses the actor name when recorded', () => {
    expect(historyActorName({ action: 'APPROVE', actorName: 'Ali' }, 'Jane Tan')).toBe('Ali');
  });
  it('credits the request to the requester when the system raised it', () => {
    expect(historyActorName({ action: 'START', actorName: null }, 'Jane Tan')).toBe('Jane Tan');
  });
  it('falls back to System otherwise', () => {
    expect(historyActorName({ action: 'ESCALATE', actorName: null }, 'Jane Tan')).toBe('System');
    expect(historyActorName({ action: 'START', actorName: null }, null)).toBe('System');
  });
});
