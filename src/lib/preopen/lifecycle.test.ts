import { describe, expect, it } from 'vitest';
import { ACTION_STATUSES, CHECK_STATUSES, type ActionStatus, type CheckStatus } from './types';
import {
  ACTION_TRANSITIONS,
  TERMINAL_CHECK_STATUSES,
  actionsEditable,
  canMoveAction,
  initialStatus,
  isConsumable,
  isTerminalCheckStatus,
  qcSignState,
  statusAfterActions,
} from './lifecycle';

const T = '2026-11-04T08:00:00Z';
const act = (status: ActionStatus, verifiedAt: Date | string | null = null) => ({ status, verifiedAt });
const NON_TERMINAL: CheckStatus[] = ['SUBMITTED', 'IN_PREP', 'READY_FOR_QC', 'QC_FAILED'];

describe('ACTION_TRANSITIONS / canMoveAction', () => {
  it('lists exactly the allowed moves', () => {
    expect(ACTION_TRANSITIONS).toEqual({
      OPEN: ['IN_PROGRESS', 'DONE', 'WAIVED'],
      IN_PROGRESS: ['OPEN', 'DONE', 'WAIVED'],
      DONE: ['OPEN'],
      WAIVED: ['OPEN'],
    });
  });

  it('has an entry for every action status', () => {
    expect(Object.keys(ACTION_TRANSITIONS).sort()).toEqual([...ACTION_STATUSES].sort());
  });

  it('allows the listed moves and refuses every other pair', () => {
    for (const from of ACTION_STATUSES) {
      for (const to of ACTION_STATUSES) {
        const expected = (ACTION_TRANSITIONS[from] as readonly ActionStatus[]).includes(to);
        expect(canMoveAction(from, to), `${from}->${to}`).toBe(expected);
      }
    }
    expect(canMoveAction('DONE', 'WAIVED')).toBe(false);
    expect(canMoveAction('WAIVED', 'DONE')).toBe(false);
    expect(canMoveAction('OPEN', 'OPEN')).toBe(false);
  });

  it('refuses unknown statuses', () => {
    expect(canMoveAction('BOGUS' as ActionStatus, 'OPEN')).toBe(false);
  });
});

describe('terminal statuses', () => {
  it('are QC_PASSED, LAPSED and CONSUMED', () => {
    expect([...TERMINAL_CHECK_STATUSES]).toEqual(['QC_PASSED', 'LAPSED', 'CONSUMED']);
    for (const s of CHECK_STATUSES) {
      expect(isTerminalCheckStatus(s), s).toBe(!NON_TERMINAL.includes(s));
    }
  });
});

describe('statusAfterActions', () => {
  it('returns a terminal status unchanged', () => {
    for (const s of TERMINAL_CHECK_STATUSES) {
      expect(statusAfterActions(s, [act('OPEN')])).toBe(s);
      expect(statusAfterActions(s, [])).toBe(s);
    }
  });

  it('gives IN_PREP while any action is OPEN or IN_PROGRESS', () => {
    for (const s of NON_TERMINAL) {
      expect(statusAfterActions(s, [act('DONE'), act('OPEN')])).toBe('IN_PREP');
      expect(statusAfterActions(s, [act('WAIVED'), act('IN_PROGRESS')])).toBe('IN_PREP');
    }
  });

  it('gives READY_FOR_QC when every action is DONE or WAIVED, or there are none', () => {
    for (const s of NON_TERMINAL) {
      expect(statusAfterActions(s, [act('DONE'), act('WAIVED')])).toBe('READY_FOR_QC');
      expect(statusAfterActions(s, [])).toBe('READY_FOR_QC');
    }
  });

  it('does not mutate the actions', () => {
    const actions = Object.freeze([Object.freeze(act('OPEN'))]);
    expect(() => statusAfterActions('SUBMITTED', actions)).not.toThrow();
  });
});

describe('initialStatus', () => {
  it('goes straight to READY_FOR_QC with no actions, otherwise SUBMITTED', () => {
    expect(initialStatus(0)).toBe('READY_FOR_QC');
    expect(initialStatus(1)).toBe('SUBMITTED');
    expect(initialStatus(12)).toBe('SUBMITTED');
  });
});

describe('actionsEditable', () => {
  it('is true for non-terminal statuses and false for terminal ones', () => {
    for (const s of CHECK_STATUSES) expect(actionsEditable(s), s).toBe(NON_TERMINAL.includes(s));
  });
});

describe('qcSignState', () => {
  it('refuses unless READY_FOR_QC', () => {
    for (const s of CHECK_STATUSES.filter((x) => x !== 'READY_FOR_QC')) {
      expect(qcSignState(s, [act('DONE', T)])).toEqual({ ok: false, reason: 'Not ready for QC' });
    }
  });

  it('counts DONE and WAIVED actions that lack verifiedAt', () => {
    expect(qcSignState('READY_FOR_QC', [act('DONE'), act('WAIVED', T)])).toEqual({
      ok: false,
      reason: '1 actions not verified',
    });
    expect(qcSignState('READY_FOR_QC', [act('DONE'), act('WAIVED'), act('DONE', new Date(T))])).toEqual({
      ok: false,
      reason: '2 actions not verified',
    });
  });

  it('treats an undefined verifiedAt as not verified', () => {
    expect(qcSignState('READY_FOR_QC', [{ status: 'DONE' }])).toEqual({ ok: false, reason: '1 actions not verified' });
  });

  it('is ok when every action is verified, or there are none', () => {
    expect(qcSignState('READY_FOR_QC', [act('DONE', T), act('WAIVED', new Date(T))])).toEqual({ ok: true });
    expect(qcSignState('READY_FOR_QC', [])).toEqual({ ok: true });
  });
});

describe('isConsumable', () => {
  it('is true only for an unconsumed, unlapsed QC_PASSED check', () => {
    expect(isConsumable({ status: 'QC_PASSED', consumedAt: null, lapsedAt: null })).toBe(true);
    expect(isConsumable({ status: 'QC_PASSED' })).toBe(true);
    expect(isConsumable({ status: 'QC_PASSED', consumedAt: T, lapsedAt: null })).toBe(false);
    expect(isConsumable({ status: 'QC_PASSED', consumedAt: null, lapsedAt: new Date(T) })).toBe(false);
    for (const s of CHECK_STATUSES.filter((x) => x !== 'QC_PASSED')) {
      expect(isConsumable({ status: s, consumedAt: null, lapsedAt: null }), s).toBe(false);
    }
  });
});
