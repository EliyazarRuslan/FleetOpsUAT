import { hydrateDraft } from './draftHydration';
import { cardForCarComingBack } from '../_components/condition/legStart';
import { describe, expect, it } from 'vitest';
import type { DetailingCard } from '@/lib/mobile/types';
import { formFromCard } from './formFromCard';

const card = (over: Partial<DetailingCard> = {}) =>
  ({ id: 'J1', dispatchId: 'D1', detailNo: null, jobRef: 'CRSVC9', status: 'IN_PROGRESS', actionTaken: 'old words', replacementVehicle: null, ...over }) as DetailingCard;

describe('formFromCard', () => {
  it('starts an open visit with a blank Action Taken; a completed job shows the stored text', () => {
    expect(formFromCard(card(), {}).actionTaken).toBe('');
    expect(formFromCard(card({ status: 'COMPLETED' }), {}).actionTaken).toBe('old words');
  });

  it('the draft wins over card values, but the planner replacement plate and Detail No. win over the draft', () => {
    const f = formFromCard(card({ replacementVehicle: 'SKX1', replacementVehicleModel: 'Vios', remarks: 'card' }), {
      remarks: 'draft',
      replacementVehicle: '',
      detailNo: '',
    });
    expect(f.remarks).toBe('draft');
    expect(f.replacementVehicle).toBe('SKX1');
    expect(f.detailNo).toBe('CRSVC9');
  });
});

it('takes the office agreement only from the job car', () => {
  const old = { agreementNo: 'OLD', agreementStatus: 'COMPLETE' };
  const current = { agreementNo: 'A', agreementStatus: 'ACTIVE' };
  expect(hydrateDraft(old)).toEqual({});
  expect(formFromCard(card(current), old)).toMatchObject(current);
  expect(cardForCarComingBack(card(current), 'S2')).toMatchObject({ agreementNo: null, agreementStatus: null });
});
