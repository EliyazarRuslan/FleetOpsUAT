import { describe, expect, it } from 'vitest';
import { ACTION_EFFECT } from '@/lib/mobile/statusLanguage';
import {
  JOB_COMPLETED_NOTICE,
  REOPEN_PENDING_NOTICE,
  RETURN_NEEDS_COLLECTED_REASON,
  SCOPE_LOCKED_NOTICE,
  START_WAITS_FOR_DEPART_REASON,
  SUBMIT_LOCKED_REASON,
  deriveNextAction,
  type NextActionInput,
} from './nextAction';

const base: NextActionInput = {
  isCompleted: false,
  reopenStatus: null,
  scopeLocked: false,
  notStarted: false,
  submitError: '',
  startBlockedReason: null,
  manualStart: false,
  isReadyReturn: false,
  openRental: false,
  closeRental: false,
  submitLocked: false,
  showCollected: false,
  collected: false,
  showDelivered: false,
  delivered: false,
  showReturn: false,
  returned: false,
  showScopeCompleted: false,
  scopeCompleted: false,
  openClose: false,
  readingRequired: false,
  submitToWorkshop: false,
};
const at = (over: Partial<NextActionInput>) => deriveNextAction({ ...base, ...over });

/** A multi-CCR collection visit, started: pair chips present, Submit locked. */
const pairVisit: Partial<NextActionInput> = {
  submitLocked: true,
  showCollected: true,
  showDelivered: true,
  showScopeCompleted: true,
};

describe('deriveNextAction — read-only states', () => {
  it('completed job: Reopen Job is the only action', () => {
    const p = at({ isCompleted: true });
    expect(p.primary?.label).toBe('Reopen Job');
    expect(p.primary?.effect).toBe(ACTION_EFFECT.reopen);
    expect(p.notice).toBe(JOB_COMPLETED_NOTICE);
    expect(p.save).toBe(false);
  });

  it('reopen pending: no primary, explains the wait', () => {
    const p = at({ isCompleted: true, reopenStatus: 'PENDING' });
    expect(p.primary).toBeNull();
    expect(p.notice).toBe(REOPEN_PENDING_NOTICE);
  });

  it('scope locked: no primary, says the job stays open (visit ≠ job)', () => {
    const p = at({ scopeLocked: true });
    expect(p.primary).toBeNull();
    expect(p.notice).toBe(SCOPE_LOCKED_NOTICE);
    expect(p.notice).toMatch(/job stays open/);
  });
});

describe('deriveNextAction — start gate', () => {
  it('auto-start shows the in-flight Start', () => {
    const p = at({ notStarted: true });
    expect(p.mode).toBe('auto-starting');
    expect(p.primary).toMatchObject({ kind: 'start', autoStarting: true });
  });

  it('a replacement decision blocks Start with the concrete reason; Save stays', () => {
    const reason = 'Waiting for the CCE to decide Replacement Yes/No';
    const p = at({ notStarted: true, startBlockedReason: reason });
    expect(p.primary).toMatchObject({ kind: 'start', label: 'Start Job', disabledReason: reason });
    expect(p.save).toBe(true);
  });

  it('a required reading says Start opens the dashboard reading first', () => {
    const p = at({ notStarted: true, manualStart: true, readingRequired: true });
    expect(p.primary?.effect).toBe(ACTION_EFFECT['start-with-reading']);
    expect(p.primary?.disabledReason).toBeNull();
  });
});

describe('deriveNextAction — working', () => {
  it('multi-CCR visit: Collected first, then Completed Job (visit only), then locked Submit', () => {
    const first = at(pairVisit);
    expect(first.primary?.kind).toBe('collected');
    expect(first.others.map((o) => o.kind)).toEqual(['delivered', 'scope-completed']);

    const second = at({ ...pairVisit, collected: true });
    expect(second.primary).toMatchObject({ kind: 'scope-completed', label: 'Completed Job' });
    expect(second.primary?.effect).toBe(ACTION_EFFECT['visit-done']);
    expect(second.others).toEqual([
      { kind: 'delivered', done: false, blocked: false },
      { kind: 'collected', done: true, blocked: false },
    ]);

    const last = at({ ...pairVisit, collected: true, scopeCompleted: true });
    expect(last.primary).toMatchObject({ kind: 'submit', disabledReason: SUBMIT_LOCKED_REASON });
  });

  it('recovery / legacy visit: Submit is primary, milestone chips stay reachable', () => {
    const p = at({ showCollected: true, showScopeCompleted: true });
    expect(p.primary).toMatchObject({ kind: 'submit', label: 'Submit Job', disabledReason: null });
    expect(p.primary?.effect).toBe(ACTION_EFFECT['submit-report']);
    expect(p.others.map((o) => o.kind)).toEqual(['collected', 'scope-completed']);
    expect(p.save).toBe(true);
  });

  it('a Workshop park says the job moves to Workshop, not that it closes', () => {
    expect(at({ submitToWorkshop: true }).primary?.effect).toBe(ACTION_EFFECT['submit-to-workshop']);
  });
});

describe('deriveNextAction — rental and return legs', () => {
  it('open rental: Delivered, then Submit Job (completes the visit only); Failed Job until delivered', () => {
    const before = at({ openRental: true });
    expect(before.primary).toMatchObject({ kind: 'delivered', label: 'Delivered' });
    expect(before.failed).toBe(true);
    const after = at({ openRental: true, delivered: true });
    expect(after.primary).toMatchObject({ kind: 'scope-completed', label: 'Submit Job' });
    expect(after.primary?.effect).toBe(ACTION_EFFECT['visit-done']);
    expect(after.failed).toBe(false);
  });

  it('open-close labels the one press for both legs', () => {
    const p = at({ openRental: true, openClose: true });
    expect(p.primary?.label).toBe('Delivered/Collected');
    expect(p.primary?.effect).toBe(ACTION_EFFECT['delivered-collected']);
  });

  it('close rental: Collected completes the visit; done shows as done', () => {
    expect(at({ closeRental: true }).primary?.effect).toBe(ACTION_EFFECT['close-rental-collected']);
    expect(at({ closeRental: true, collected: true }).primary).toMatchObject({ done: true, effect: null });
  });

  it('ready to return: Collected → Return → Submit, Submit always reachable', () => {
    const rr = { isReadyReturn: true, showCollected: true, showReturn: true, showScopeCompleted: true };
    expect(at(rr).primary?.kind).toBe('collected');
    expect(at(rr).others.map((o) => o.kind)).toContain('submit');
    expect(at(rr).others.find((o) => o.kind === 'return')?.blocked).toBe(true);
    const ret = at({ ...rr, collected: true });
    expect(ret.primary).toMatchObject({ kind: 'return', disabledReason: null });
    expect(at({ ...rr, collected: true, returned: true }).primary?.kind).toBe('submit');
  });

  it('a Return without Collected explains itself', () => {
    const p = at({ isReadyReturn: true, showReturn: true });
    expect(p.primary).toMatchObject({ kind: 'return', disabledReason: RETURN_NEEDS_COLLECTED_REASON });
  });
});

describe('deriveNextAction — Early Job Depart', () => {
  const unstarted: Partial<NextActionInput> = { notStarted: true, manualStart: true, readingRequired: true };
  const depart = (over: Partial<NonNullable<NextActionInput['depart']>> = {}) => ({
    available: true, leads: true, open: true, opensAt: '07:00', ...over,
  });

  it('an undeparted scheduled Early Job makes Depart the next action; Start waits as a chip', () => {
    const p = at({ ...unstarted, depart: depart() });
    expect(p.mode).toBe('not-started');
    expect(p.primary).toMatchObject({ kind: 'depart', label: 'Depart', disabledReason: null, effect: ACTION_EFFECT.depart });
    expect(p.others).toEqual([{ kind: 'start', done: false, blocked: false, reason: null }]);
    expect(p.save).toBe(true);
  });

  it('Depart before it opens is disabled with the opening time; Start stays tappable', () => {
    const p = at({ ...unstarted, depart: depart({ open: false }) });
    expect(p.primary).toMatchObject({ kind: 'depart', disabledReason: 'Depart opens at 07:00.' });
    expect(p.others[0]).toMatchObject({ kind: 'start', blocked: false });
  });

  it('Start waits behind a live Depart', () => {
    const p = at({ ...unstarted, startBlockedReason: START_WAITS_FOR_DEPART_REASON, depart: depart() });
    expect(p.others[0]).toMatchObject({ kind: 'start', blocked: true, reason: START_WAITS_FOR_DEPART_REASON });
    const optional = at({ ...unstarted, startBlockedReason: START_WAITS_FOR_DEPART_REASON, depart: depart({ leads: false }) });
    expect(optional.primary).toMatchObject({ kind: 'start', disabledReason: START_WAITS_FOR_DEPART_REASON });
  });

  it('an optional Depart (not a scheduled Early Job) is a chip beside Start', () => {
    const p = at({ ...unstarted, depart: depart({ leads: false }) });
    expect(p.primary).toMatchObject({ kind: 'start' });
    expect(p.others).toEqual([{ kind: 'depart', done: false, blocked: false, reason: null }]);
    const closed = at({ ...unstarted, depart: depart({ leads: false, open: false }) });
    expect(closed.others[0]).toMatchObject({ kind: 'depart', blocked: true, reason: 'Depart opens at 07:00.' });
  });

  it('after Depart (or with no Depart) Start is the next action again', () => {
    expect(at({ ...unstarted, depart: depart({ available: false, leads: false }) }).primary).toMatchObject({ kind: 'start' });
    expect(at({ ...unstarted, depart: depart({ available: false, leads: false }) }).others).toEqual([]);
    expect(at({ ...unstarted, depart: null }).others).toEqual([]);
  });

  it('an auto-starting visit keeps an optional Depart reachable', () => {
    const p = at({ notStarted: true, depart: depart({ leads: false }) });
    expect(p.mode).toBe('auto-starting');
    expect(p.others.map((o) => o.kind)).toEqual(['depart']);
  });
});

