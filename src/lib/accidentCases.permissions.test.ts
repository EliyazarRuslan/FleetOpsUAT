import { describe, expect, it } from 'vitest';
import {
  ACCIDENT_ACTION_PERMISSION,
  ACCIDENT_ACTIONS,
  remarkImpliedAction,
  sectionMoveActions,
} from './accidentCases';

describe('ACCIDENT_ACTION_PERMISSION', () => {
  it('maps every lifecycle action to its accidents catalog key', () => {
    expect(Object.keys(ACCIDENT_ACTION_PERMISSION).sort()).toEqual([...ACCIDENT_ACTIONS].sort());
    expect(ACCIDENT_ACTION_PERMISSION).toEqual({
      REPAIR_DONE: 'mark-repair-done',
      MARK_BILLED: 'mark-billed',
      CLOSE_MX: 'close-mx',
      REOPEN: 'reopen',
    });
  });
});

describe('remarkImpliedAction', () => {
  it('"Repair done" on a Backlog case completes the repair', () => {
    expect(remarkImpliedAction('Repair done', 'In Workshop')).toBe('REPAIR_DONE');
    expect(remarkImpliedAction(' repair DONE ', 'Active Backlog')).toBe('REPAIR_DONE');
  });

  it('"Repair not done" on a Repair Done case reopens it', () => {
    expect(remarkImpliedAction('Repair not done', 'Repair Completed')).toBe('REOPEN');
  });

  it('is a plain edit otherwise', () => {
    expect(remarkImpliedAction('Repair done', 'Repair Completed')).toBeNull();
    expect(remarkImpliedAction('Repair not done', 'Active Backlog')).toBeNull();
    expect(remarkImpliedAction('waiting parts', 'Active Backlog')).toBeNull();
    expect(remarkImpliedAction(undefined, 'Active Backlog')).toBeNull();
  });
});

describe('sectionMoveActions', () => {
  it('moves inside the Backlog need no lifecycle action', () => {
    expect(sectionMoveActions('Active Backlog', 'In Workshop')).toEqual([]);
    expect(sectionMoveActions(null, 'REPAIR DONE PENDING FOR BILLING')).toEqual([]);
  });

  it('Backlog → Repair Done register is a repair completion', () => {
    expect(sectionMoveActions('In Workshop', 'Repair Completed')).toEqual(['REPAIR_DONE']);
  });

  it('Backlog → MX Closed is a completion and an MX close', () => {
    expect(sectionMoveActions('Active Backlog', 'Case done and MX Closed')).toEqual(['REPAIR_DONE', 'CLOSE_MX']);
  });

  it('closing MX inside the Repair Done register needs close-mx', () => {
    expect(sectionMoveActions('Case done and To Close MX', 'Case done and MX Closed')).toEqual(['CLOSE_MX']);
  });

  it('leaving MX Closed or the Repair Done register is a reopen', () => {
    expect(sectionMoveActions('Case done and MX Closed', 'Claiming TP')).toEqual(['REOPEN']);
    expect(sectionMoveActions('Repair Completed', 'Active Backlog')).toEqual(['REOPEN']);
  });

  it('plain moves inside Repair Done and no-op moves need nothing', () => {
    expect(sectionMoveActions('Repair Completed', 'Claiming TP')).toEqual([]);
    expect(sectionMoveActions('Case done and MX Closed', 'Case done and MX Closed')).toEqual([]);
  });
});
