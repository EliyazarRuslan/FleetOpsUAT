import { describe, expect, it } from 'vitest';
import type { MobileWorkshopPair } from '@/lib/mobile/types';
import {
  canAddJobTypeRow,
  customerReadingPoint,
  deriveJobFlags,
  deriveMileageModes,
  deriveVisitFlags,
  detailingHomePath,
  recoveryOtAutoStartDue,
  type JobFlagsInput,
} from './detailingFormFlags';

function pair(over: Partial<MobileWorkshopPair> = {}): MobileWorkshopPair {
  return {
    workshop: 'CITY TYRE',
    scope: 'Change Of Tyre',
    seq: 1,
    ccr: 'Ali',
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
  };
}

describe('deriveVisitFlags', () => {
  it('legacy job without pairs falls back to whole-job photos', () => {
    const v = deriveVisitFlags([], ['/uploads/a.jpg']);
    expect(v.currentVisitIdx).toBe(-1);
    expect(v.currentVisitPair).toBeNull();
    expect(v.currentVisitSaved).toEqual(['/uploads/a.jpg']);
    expect(v.previousVisitGroups).toEqual([]);
    expect(v.openRentalVisit).toBe(false);
    expect(v.closeRentalVisit).toBe(false);
  });

  it('current visit = first outstanding pair of mine; earlier pairs with photos group read-only', () => {
    const done = pair({ seq: 1, completed: true, photos: ['/uploads/1.jpg'] });
    const other = pair({ seq: 2, mine: false, ccr: 'Bob', photos: [] });
    const current = pair({ seq: 3, photos: ['/uploads/3.jpg'] });
    const v = deriveVisitFlags([done, other, current], ['/uploads/job.jpg']);
    expect(v.currentVisitIdx).toBe(2);
    expect(v.currentVisitSaved).toEqual(['/uploads/3.jpg']);
    expect(v.previousVisitGroups).toEqual([
      { label: 'CITY TYRE · Change Of Tyre', ccr: 'Ali', photos: ['/uploads/1.jpg'] },
    ]);
  });

  it('labels an earlier visit without workshop/scope text', () => {
    const v = deriveVisitFlags(
      [pair({ workshop: '', scope: '', completed: true, photos: ['/uploads/x.jpg'] })],
      [],
    );
    expect(v.previousVisitGroups[0].label).toBe('Earlier visit');
  });
});

const jobBase: JobFlagsInput = {
  form: { timeSlot: 'AM', detailNo: 'CRSVC00037', replacementVehicle: '' },
  workshopPairs: [],
  currentVisitPair: null,
  openRentalVisit: false,
  isCompleted: false,
  scopeSubmitted: false,
  serverLocked: false,
  scopeCompleted: false,
  isReadyReturn: false,
  visitStarted: null,
  visitReturned: null,
  attendedBy: null,
  pickUpBy: null,
  meFullName: 'Ali Baba',
  reviewMode: false,
  isWeekLead: false,
  srtLeadPending: false,
  replacementDecision: null,
};

describe('deriveJobFlags', () => {
  it('unstarted detailing job: Start pending, fields locked, replacement decision blocks Start', () => {
    const f = deriveJobFlags(jobBase);
    expect(f.jobLockedForMe).toBe(false);
    expect(f.notStarted).toBe(true);
    expect(f.fieldsLocked).toBe(true);
    expect(f.replDecisionPending).toBe(true);
    expect(f.startBlockedReason).toBe('Waiting for the CCE to decide Replacement Yes/No');
    expect(f.isRecoveryLane).toBe(false);
    expect(f.manualStart).toBe(false);
  });

  it('a decided replacement (or assigned plate) clears the Start block', () => {
    expect(deriveJobFlags({ ...jobBase, replacementDecision: 'NONE' }).replDecisionPending).toBe(false);
    expect(
      deriveJobFlags({ ...jobBase, form: { ...jobBase.form, replacementVehicle: 'SBA1234A' } }).replDecisionPending,
    ).toBe(false);
  });

  it('per-visit Start gate wins over the legacy attendedBy gate', () => {
    expect(deriveJobFlags({ ...jobBase, attendedBy: 'Ali', visitStarted: false }).notStarted).toBe(true);
    expect(deriveJobFlags({ ...jobBase, attendedBy: null, visitStarted: true }).notStarted).toBe(false);
    expect(deriveJobFlags({ ...jobBase, attendedBy: 'Ali' }).notStarted).toBe(false);
  });

  it('lock shapes: completed / scope submitted / server 409 / scope done (unless READY_RETURN)', () => {
    expect(deriveJobFlags({ ...jobBase, isCompleted: true }).jobLockedForMe).toBe(true);
    expect(deriveJobFlags({ ...jobBase, scopeSubmitted: true }).jobLockedForMe).toBe(true);
    expect(deriveJobFlags({ ...jobBase, serverLocked: true }).jobLockedForMe).toBe(true);
    const scopeDone = deriveJobFlags({ ...jobBase, scopeCompleted: true });
    expect(scopeDone.jobLockedForMe).toBe(true);
    expect(scopeDone.scopeLocked).toBe(true);
    const readyReturn = deriveJobFlags({ ...jobBase, scopeCompleted: true, isReadyReturn: true, visitReturned: false });
    expect(readyReturn.jobLockedForMe).toBe(false);
    expect(readyReturn.notStarted).toBe(false);
    expect(readyReturn.showReturn).toBe(true);
    // Completed → scopeLocked is false (the footer offers Reopen instead).
    expect(deriveJobFlags({ ...jobBase, isCompleted: true }).scopeLocked).toBe(false);
  });

  it('recovery lane: holder auto-starts, No. 1 gets manual Start, others view only', () => {
    const recovery = { ...jobBase, form: { ...jobBase.form, timeSlot: 'BREAKDOWN' } };
    const holder = deriveJobFlags(recovery);
    expect(holder.isRecoveryLane).toBe(true);
    expect(holder.isRecoveryVisit).toBe(true);
    expect(holder.viewerOnly).toBe(false);
    expect(holder.suppressAutoStart).toBe(false);
    expect(holder.replDecisionPending).toBe(false);

    const lead = deriveJobFlags({ ...recovery, isWeekLead: true });
    expect(lead.viewerOnly).toBe(true);
    expect(lead.suppressAutoStart).toBe(true);
    expect(lead.manualStart).toBe(false);

    const leadHolding = deriveJobFlags({ ...recovery, isWeekLead: true, pickUpBy: 'ali baba' });
    expect(leadHolding.viewerOnly).toBe(false);
    expect(leadHolding.manualStart).toBe(true);
    expect(leadHolding.suppressAutoStart).toBe(true);

    const pendingLead = deriveJobFlags({ ...recovery, srtLeadPending: true });
    expect(pendingLead.leadCheckPending).toBe(true);
    expect(pendingLead.manualStart).toBe(true);

    const reviewer = deriveJobFlags({ ...recovery, reviewMode: true, workshopPairs: [pair()] });
    expect(reviewer.fieldsLocked).toBe(true);
    expect(reviewer.photosLocked).toBe(true);
    expect(reviewer.manualStart).toBe(false);
  });

  it('a later-added scope on a recovery job is detailing work; Return leg stays recovery', () => {
    const recovery = { ...jobBase, form: { ...jobBase.form, detailNo: 'CRSR00012' } };
    expect(deriveJobFlags({ ...recovery, currentVisitPair: pair({ seq: 2 }) }).isRecoveryVisit).toBe(false);
    expect(
      deriveJobFlags({ ...recovery, currentVisitPair: pair({ seq: 2, scope: 'Returning of Vehicle' }) }).isRecoveryVisit,
    ).toBe(true);
  });
});

describe('canAddJobTypeRow', () => {
  it('needs every row filled and options left', () => {
    expect(canAddJobTypeRow([''])).toBe(false);
    expect(canAddJobTypeRow(['Servicing'])).toBe(true);
    expect(canAddJobTypeRow(['Servicing', ''])).toBe(false);
  });
});

describe('detailingHomePath', () => {
  it.each([
    ['/m/recoveries/job', '/m/recoveries'],
    ['/m/recoveries', '/m/recoveries'],
    ['/m/assignments/detailing', '/m/assignments'],
    ['/m/other', '/m/assignments'],
  ])('%s → %s', (pathname, home) => {
    expect(detailingHomePath(pathname)).toBe(home);
  });
});

describe('deriveMileageModes', () => {
  const base = { notStarted: true, isRecoveryLane: false, replacementTracked: false, customerReading: 'collection' as const };
  const reads = (startReading: string) => ({ mileageRequired: startReading !== 'none', startReading });
  it.each([
    ['unstarted, normal lane: the customer vehicle', base, reads('customer')],
    ['unstarted, normal lane with a replacement: the CCR picks', { ...base, replacementTracked: true }, reads('choose')],
    ['unstarted movement in between', { ...base, customerReading: 'none' as const }, reads('none')],
    ['started, normal lane', { ...base, notStarted: false }, reads('none')],
    // Recovery: the SRT moves before reaching the broken-down car (read at Collected instead).
    ['unstarted recovery, no replacement: Start reads nothing', { ...base, isRecoveryLane: true }, reads('none')],
    ['unstarted recovery driving a replacement out: the replacement', { ...base, isRecoveryLane: true, replacementTracked: true }, reads('replacement')],
    ['started recovery', { ...base, notStarted: false, isRecoveryLane: true, replacementTracked: true }, reads('none')],
  ])('%s', (_label, input, expected) => {
    expect(deriveMileageModes(input)).toEqual(expected);
  });
});

describe('customerReadingPoint', () => {
  const servicing = pair({ seq: 1, workshop: 'BORNEO (PANDAN)', scope: '1st Servicing' });
  const point = (currentVisitPair: MobileWorkshopPair | null, workshopPairs: MobileWorkshopPair[], isReadyReturn = false) =>
    customerReadingPoint({ isReadyReturn, currentVisitPair, workshopPairs });

  it('the visit that takes the vehicle from the customer is the collection', () => {
    expect(point(servicing, [servicing])).toBe('collection');
    expect(point(null, [])).toBe('collection'); // legacy job without pairs
    const collectedByMe = { ...servicing, collected: true };
    expect(point(collectedByMe, [collectedByMe])).toBe('collection');
  });

  it('a later visit is a movement in between once the vehicle is in our hands', () => {
    const first = { ...servicing, collected: true, completed: true };
    const toSecondWorkshop = pair({ seq: 2, workshop: 'CITY TYRE', scope: 'Change Of Tyre' });
    const toHq = pair({ seq: 3, workshop: 'HQ', scope: 'Bring back to HQ', mine: false });
    expect(point(toSecondWorkshop, [first, toSecondWorkshop, toHq])).toBe('none');
    expect(point(toHq, [first, toSecondWorkshop, toHq])).toBe('none');
  });

  it('an earlier visit that did not take the vehicle leaves the next one a collection', () => {
    const missed = { ...servicing, unsuccessful: true, collected: true };
    const notCollected = { ...servicing, completed: true };
    const again = pair({ seq: 2 });
    expect(point(again, [missed, again])).toBe('collection');
    expect(point(again, [notCollected, again])).toBe('collection');
  });

  it('after a hand-back, the next visit collects again', () => {
    const first = { ...servicing, collected: true, completed: true };
    const back = pair({ seq: 2, scope: 'Returning of Vehicle', collected: true, returned: true, completed: true });
    const again = pair({ seq: 3 });
    expect(point(again, [first, back, again])).toBe('collection');
  });

  it('on a Ready To Return job only the "Returning of Vehicle" visit is the return', () => {
    const first = { ...servicing, collected: true, completed: true };
    const back = pair({ seq: 2, workshop: 'BORNEO (PANDAN)', scope: ' returning of vehicle ' });
    const toHq = pair({ seq: 2, workshop: 'HQ', scope: 'Bring back to HQ' });
    expect(point(back, [first, back], true)).toBe('return');
    expect(point(toHq, [first, toHq], true)).toBe('none');
    expect(point(null, [first], true)).toBe('none');
    // A return visit added by hand, before the job is flagged, is still the return.
    expect(point(back, [first, back])).toBe('return');
  });

  it('rental legs keep their Start reading', () => {
    const closed = pair({ seq: 1, scope: 'Close Rental', collected: true, completed: true });
    const open = pair({ seq: 2, scope: 'Open Rental' });
    const close = pair({ seq: 2, scope: 'Close Rental' });
    const openClose = pair({ seq: 2, scope: 'Open-Close Rental' });
    expect(point(open, [closed, open])).toBe('collection');
    expect(point(close, [closed, close], true)).toBe('collection');
    expect(point(openClose, [closed, openClose])).toBe('collection');
  });

  it('deriveJobFlags carries it for the page, and keeps the Start of a movement in between a tap', () => {
    const first = { ...servicing, collected: true, completed: true, mine: false };
    const next = pair({ seq: 2 });
    const between = { ...jobBase, replacementDecision: 'NONE', visitStarted: false, workshopPairs: [first, next], currentVisitPair: next };
    expect(deriveJobFlags(between)).toMatchObject({ customerReading: 'none', notStarted: true, suppressAutoStart: true, manualStart: true });
    // Review mode still shows no Start at all.
    expect(deriveJobFlags({ ...between, reviewMode: true }).manualStart).toBe(false);
    // The collecting visit is unchanged: its Start sheet is what holds the start.
    expect(deriveJobFlags({ ...jobBase, visitStarted: false })).toMatchObject({ customerReading: 'collection', suppressAutoStart: false, manualStart: false });
    // The recovery lane keeps its own start rules (the assigned SRT auto-starts).
    const recovery = { ...between, form: { ...jobBase.form, timeSlot: 'BREAKDOWN' } };
    expect(deriveJobFlags(recovery)).toMatchObject({ suppressAutoStart: false, manualStart: false });
  });
});

describe('recoveryOtAutoStartDue', () => {
  const blank = { overtimeStart: '', overtimeEnd: '' };
  it('fires only on an open recovery visit past 17:30 with an untouched OT block', () => {
    expect(recoveryOtAutoStartDue(blank, true, false, () => '17:31')).toBe(true);
    expect(recoveryOtAutoStartDue(blank, true, false, () => '17:30')).toBe(false);
    expect(recoveryOtAutoStartDue(blank, false, false, () => '18:00')).toBe(false);
    expect(recoveryOtAutoStartDue(blank, true, true, () => '18:00')).toBe(false);
    expect(recoveryOtAutoStartDue({ overtimeStart: '17:00', overtimeEnd: '' }, true, false, () => '18:00')).toBe(false);
  });
  it('does not read the clock when the cheaper gates fail', () => {
    let reads = 0;
    recoveryOtAutoStartDue(blank, false, false, () => { reads += 1; return '18:00'; });
    expect(reads).toBe(0);
  });
});
