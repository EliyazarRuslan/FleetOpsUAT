import { describe, expect, it } from 'vitest';
import type { MobileWorkshopPair } from '@/lib/mobile/types';
import { EMPTY_FORM } from './formDefaults';
import { deriveVisitIdentity, type VisitIdentityInput } from './visitIdentity';

const pair = (over: Partial<MobileWorkshopPair> = {}): MobileWorkshopPair => ({
  workshop: 'MV Changi', scope: 'Servicing', seq: 1, ccr: 'Me', completed: false, unsuccessful: false, mine: true,
  started: true, collected: false, returned: false, delivered: false, replacementKept: false, photos: [], ...over,
});

const base: VisitIdentityInput = {
  form: { ...EMPTY_FORM, vehicleNumber: 'SGL1234A', vehicleModel: 'Hilux', addressOfDetail: '1 Tuas Ave', detailNo: 'CRSVC1-01' },
  jobStatus: 'IN_PROGRESS',
  workshopPairs: [pair()],
  currentVisitPair: pair(),
  leg: { recovery: false, openRental: false, openClose: false, closeRental: false, readyReturn: false },
  milestones: { visitStarted: true, visitCollected: false, visitReturned: false, visitDelivered: false },
  attendedBy: 'Ali',
  meFullName: 'ali',
  notStarted: false,
  visitDone: false,
};
const at = (over: Partial<VisitIdentityInput>) => deriveVisitIdentity({ ...base, ...over });

describe('deriveVisitIdentity', () => {
  it('leads with the plate, the visit task and its own progress', () => {
    const v = at({});
    expect(v).toMatchObject({ plate: 'SGL1234A', model: 'Hilux', jobType: 'Detailing', task: 'MV Changi · Servicing' });
    expect(v.ownership).toEqual({ kind: 'mine', label: 'Attended by Ali' });
    expect(v.signal.label).toBe('In progress');
    expect(v.workflow?.steps.map((s) => s.id)).toEqual(['start', 'collect', 'visit-done']);
  });

  it('a finished visit says "Your visit is done", never "Job completed"', () => {
    expect(at({ visitDone: true }).signal.label).toBe('Your visit is done');
  });

  it('"Job completed" only from the whole job status', () => {
    expect(at({ jobStatus: 'COMPLETED', visitDone: true }).signal.label).toBe('Job completed');
  });

  it('recovery visits follow the recovery sequence; not started reads Not started', () => {
    const v = at({ leg: { ...base.leg, recovery: true }, notStarted: true, milestones: { ...base.milestones, visitStarted: false } });
    expect(v.jobType).toBe('Recovery');
    expect(v.signal.label).toBe('Not started');
    expect(v.workflow?.steps.at(-1)?.label).toBe('Submit report');
  });

  it('legacy job without visits shows no progress', () => {
    const v = at({ workshopPairs: [], currentVisitPair: null, milestones: { visitStarted: null, visitCollected: null, visitReturned: null, visitDelivered: null } });
    expect(v.workflow).toBeNull();
  });
});
