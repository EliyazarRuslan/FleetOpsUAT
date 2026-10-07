import { describe, expect, it } from 'vitest';
import { showsOnAssignmentsTab, isStillInvolved } from './assignmentVisibility';
import type { AssignmentCard, MobileWorkshopPair } from '@/lib/mobile/types';

const card = (over: Partial<AssignmentCard>): AssignmentCard =>
  ({ type: 'DETAILING', id: 'x', timeSlot: null, detailNo: null, jobRef: null, ...over }) as AssignmentCard;

describe('showsOnAssignmentsTab', () => {
  it('hides recovery-lane detailing jobs (BREAKDOWN slot)', () => {
    expect(showsOnAssignmentsTab(card({ timeSlot: 'BREAKDOWN' }))).toBe(false);
  });

  it('hides recovery-lane detailing jobs by CRSR ref even without the slot', () => {
    // Lane jobs can lose their time_slot when moved/edited — the CRSR job
    // ref still marks them as recovery work.
    expect(showsOnAssignmentsTab(card({ timeSlot: '', detailNo: 'CRSR0000008' }))).toBe(false);
    expect(showsOnAssignmentsTab(card({ timeSlot: null, jobRef: 'CRSR0000005' }))).toBe(false);
  });

  it('hides breakdown case cards — they live on the Recovery tab', () => {
    expect(
      showsOnAssignmentsTab(card({ type: 'BREAKDOWN', timeSlot: 'BREAKDOWN' } as Partial<AssignmentCard>)),
    ).toBe(false);
    expect(
      showsOnAssignmentsTab(card({ type: 'BREAKDOWN', timeSlot: null } as Partial<AssignmentCard>)),
    ).toBe(false);
  });

  it('keeps regular detailing jobs', () => {
    expect(showsOnAssignmentsTab(card({ timeSlot: 'AM' }))).toBe(true);
    expect(showsOnAssignmentsTab(card({ timeSlot: null }))).toBe(true);
    // CRSVC refs are regular detailing — the CRSR prefix must not match them.
    expect(showsOnAssignmentsTab(card({ timeSlot: '1130', detailNo: 'CRSVC00191' }))).toBe(true);
  });

  it('shows a READY_RETURN recovery job when the caller holds the return visit', () => {
    // Traffic pressed Ready to Return and assigned this CCR the "Returning of
    // Vehicle" pair — the return leg is CCR work and belongs on the Jobs tab.
    expect(
      showsOnAssignmentsTab(
        card({
          timeSlot: 'BREAKDOWN',
          detailNo: 'CRSR0000018',
          status: 'READY_RETURN',
          workshopPairs: [
            pair({ scope: 'Repair engine', ccr: 'Kirk', completed: true }),
            pair({ scope: 'Returning of Vehicle', mine: true }),
          ],
        } as Partial<AssignmentCard>),
      ),
    ).toBe(true);
  });

  it('hides a READY_RETURN recovery job whose return visit belongs to someone else', () => {
    expect(
      showsOnAssignmentsTab(
        card({
          timeSlot: 'BREAKDOWN',
          status: 'READY_RETURN',
          workshopPairs: [pair({ scope: 'Returning of Vehicle', ccr: 'Someone Else' })],
        } as Partial<AssignmentCard>),
      ),
    ).toBe(false);
  });

  it('hides a READY_RETURN recovery job once the return visit is completed', () => {
    expect(
      showsOnAssignmentsTab(
        card({
          timeSlot: 'BREAKDOWN',
          status: 'READY_RETURN',
          workshopPairs: [pair({ scope: 'Returning of Vehicle', mine: true, completed: true })],
        } as Partial<AssignmentCard>),
      ),
    ).toBe(false);
  });

  it('still hides a recovery job that is not READY_RETURN even with a mine return pair', () => {
    expect(
      showsOnAssignmentsTab(
        card({
          timeSlot: 'BREAKDOWN',
          status: 'IN_PROGRESS',
          workshopPairs: [pair({ scope: 'Returning of Vehicle', mine: true })],
        } as Partial<AssignmentCard>),
      ),
    ).toBe(false);
  });

  it('shows a recovery job when the caller holds an open LATER-added scope', () => {
    // Only the original scope (seq 1) is recovery work — a scope the CCE adds
    // afterwards is detailing and belongs on the Jobs tab for its CCR.
    expect(
      showsOnAssignmentsTab(
        card({
          timeSlot: 'BREAKDOWN',
          detailNo: 'CRSR0000023',
          status: 'IN_PROGRESS',
          workshopPairs: [
            pair({ scope: 'Engine light on', seq: 1, ccr: 'Effendy', completed: true }),
            pair({ scope: 'City Auto', seq: 2, mine: true }),
          ],
        } as Partial<AssignmentCard>),
      ),
    ).toBe(true);
  });

  it('hides a recovery job whose only mine pair is the ORIGINAL scope', () => {
    expect(
      showsOnAssignmentsTab(
        card({
          timeSlot: 'BREAKDOWN',
          status: 'IN_PROGRESS',
          workshopPairs: [
            pair({ scope: 'Engine light on', seq: 1, mine: true }),
            pair({ scope: 'City Auto', seq: 2, ccr: 'Someone Else' }),
          ],
        } as Partial<AssignmentCard>),
      ),
    ).toBe(false);
  });

  it('hides a recovery job once the caller finished their later-added scope', () => {
    expect(
      showsOnAssignmentsTab(
        card({
          timeSlot: 'BREAKDOWN',
          status: 'IN_PROGRESS',
          workshopPairs: [pair({ scope: 'City Auto', seq: 2, mine: true, completed: true })],
        } as Partial<AssignmentCard>),
      ),
    ).toBe(false);
  });

  it('later-added RETURN pair still waits for READY_RETURN', () => {
    // The return leg keeps its own gate — being seq > 1 must not surface it
    // before Traffic presses Ready to Return.
    expect(
      showsOnAssignmentsTab(
        card({
          timeSlot: 'BREAKDOWN',
          status: 'IN_PROGRESS',
          workshopPairs: [pair({ scope: 'Returning of Vehicle', seq: 3, mine: true })],
        } as Partial<AssignmentCard>),
      ),
    ).toBe(false);
  });
});

const pair = (over: Partial<MobileWorkshopPair>): MobileWorkshopPair => ({
  workshop: 'W',
  scope: 'S',
  seq: 1,
  ccr: null,
  completed: false,
  unsuccessful: false,
  mine: false,
  started: false,
  collected: false,
  returned: false,
  delivered: false,
  replacementKept: false,
  photos: [],
  ...over,
});

describe('isStillInvolved', () => {
  const job = (over: {
    workshopPairs?: MobileWorkshopPair[];
    pickUpBy?: string | null;
    attendedBy?: string | null;
  }) => ({
    workshopPairs: over.workshopPairs ?? [],
    pickUpBy: over.pickUpBy ?? null,
    attendedBy: over.attendedBy ?? null,
  });

  it('keeps a job with no workshop pairs — the dispatch IS the assignment', () => {
    expect(isStillInvolved(job({}), 'Effendy Mohd Mohtar')).toBe(true);
  });

  it('keeps a job whose pairs are all unattributed', () => {
    expect(
      isStillInvolved(job({ workshopPairs: [pair({}), pair({})] }), 'Effendy Mohd Mohtar'),
    ).toBe(true);
  });

  it('keeps a job where one of the pairs is mine', () => {
    expect(
      isStillInvolved(
        job({ workshopPairs: [pair({ ccr: 'Someone Else' }), pair({ mine: true })] }),
        'Effendy Mohd Mohtar',
      ),
    ).toBe(true);
  });

  it('hides a job whose pairs all belong to other CCRs (stale dispatch)', () => {
    // The reported bug: Effendy holds a DISPATCHED row but the planner has
    // every attributed pair on other CCRs and pick-up-by names someone else.
    expect(
      isStillInvolved(
        job({
          workshopPairs: [
            pair({ ccr: null }),
            pair({ ccr: 'Mohammad Ali Roslan' }),
            pair({ ccr: null }),
          ],
          pickUpBy: 'Mohd Eliyazar',
          attendedBy: 'Mohd Eliyazar',
        }),
        'Effendy Mohd Mohtar',
      ),
    ).toBe(false);
  });

  it('keeps a job whose pick-up-by names the caller even without a pair', () => {
    expect(
      isStillInvolved(
        job({ workshopPairs: [pair({ ccr: 'Someone Else' })], pickUpBy: 'effendy mohd mohtar' }),
        'Effendy Mohd Mohtar',
      ),
    ).toBe(true);
  });

  it('keeps a job the caller already attended', () => {
    expect(
      isStillInvolved(
        job({ workshopPairs: [pair({ ccr: 'Someone Else' })], attendedBy: 'Effendy Mohd Mohtar' }),
        'Effendy Mohd Mohtar',
      ),
    ).toBe(true);
  });

  it('hides an other-CCR job even when the caller name is empty', () => {
    expect(
      isStillInvolved(job({ workshopPairs: [pair({ ccr: 'Someone Else' })] }), null),
    ).toBe(false);
  });
});
