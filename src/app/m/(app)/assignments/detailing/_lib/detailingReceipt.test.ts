import { describe, expect, it } from 'vitest';
import type { MobileWorkshopPair } from '@/lib/mobile/types';
import { captureContext, countPhotos, detailingReceiptBase, uploadEvidence, visitPosition } from './detailingReceipt';
import { captureCategories } from './captureCategories';
import { EMPTY_CHECKLIST } from '@/lib/detailingChecklist';
import { EMPTY_PICKED_CHECKLIST } from './pickedChecklist';

const pair = (over: Partial<MobileWorkshopPair>): MobileWorkshopPair => ({ mine: false, completed: false, unsuccessful: false, ...over }) as MobileWorkshopPair;

describe('uploadEvidence', () => {
  it('received = already saved + uploaded now; the rest is on the phone or needs retry', () => {
    expect(uploadEvidence({ picked: 5, uploaded: 2, rejected: 1, alreadySaved: 3, hadToken: true })).toEqual({
      received: 5,
      onPhone: 2,
      needsRetry: 1,
      lost: 0,
    });
  });

  it('without a session nothing was uploaded or queued — the picks are reported as not received', () => {
    expect(uploadEvidence({ picked: 2, uploaded: 0, rejected: 0, alreadySaved: 1, hadToken: false })).toEqual({
      received: 1,
      onPhone: 0,
      needsRetry: 0,
      lost: 2,
    });
  });
});

describe('visitPosition / captureContext', () => {
  const pairs = [pair({ completed: true }), pair({ mine: true }), pair({})];

  it('names the caller’s current visit among the job’s visits', () => {
    expect(visitPosition(pairs)).toEqual({ index: 2, total: 3 });
    expect(visitPosition([pair({ mine: true })])).toBeNull();
    expect(captureContext({ vehicleNumber: 'sgp1a', detailNo: 'DT9' }, pairs, ' J1 ')).toEqual({
      plate: 'SGP1A',
      visitLabel: 'Job DT9 · Visit 2 of 3',
      jobId: 'J1',
    });
  });
});

describe('detailingReceiptBase', () => {
  it('carries a claim only when one was filed, and matches photos on the job id', () => {
    const common = {
      isRecovery: true,
      plate: 'sgp1a',
      detailNo: '',
      assignmentId: 'J1',
      clientReportId: 'rep-1',
      pairs: [],
      evidence: { received: 0, onPhone: 0, needsRetry: 0, lost: 0 },
    };
    const withClaim = detailingReceiptBase({ ...common, claim: { majorJobClaim: '25', totalTripAllowance: 25 } });
    expect(withClaim).toMatchObject({ title: 'Recovery Form', plate: 'SGP1A', jobRef: null, queueId: 'rep-1', claim: { amountSgd: 25 } });
    expect(withClaim.evidenceMatch).toEqual([{ field: 'jobId', value: 'J1' }]);
    expect(detailingReceiptBase({ ...common, claim: {} }).claim).toBeNull();
  });

  it('counts photos across categories', () => {
    expect(countPhotos({ front: ['a'], back: ['b', 'c'], obu: [], replacement: [] })).toBe(3);
  });
});

describe('captureCategories', () => {
  it('lists the existing categories in on-screen order; none is required today', () => {
    const cats = captureCategories({
      savedPhotoUrls: ['u1'],
      photos: [{}],
      savedChecklist: { ...EMPTY_CHECKLIST, front: ['f1'] },
      checklist: EMPTY_PICKED_CHECKLIST,
      showReplacement: false,
    });
    expect(cats.map((c) => c.label)).toEqual(["Customer's Vehicle", 'Front', 'Back', 'Dashboard']);
    expect(cats.every((c) => !c.required)).toBe(true);
    expect(cats[0]).toMatchObject({ received: 1, onPhone: 1 });
  });
});
