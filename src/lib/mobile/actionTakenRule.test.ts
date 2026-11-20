import { describe, expect, it } from 'vitest';
import { DEFAULT_FORM_RULES, isRequired } from '@/lib/formRules/catalog';
import { isRecoveryVisitOf, scopeActionTaken } from './actionTakenRule';

describe('actionTakenRule', () => {
  it('a recovery job’s first visit and its return leg are recovery work', () => {
    expect(isRecoveryVisitOf({ timeSlot: 'BREAKDOWN', detailNo: null, visitSeq: 1, visitScope: 'Tow' })).toBe(true);
    expect(isRecoveryVisitOf({ timeSlot: '0930', detailNo: 'crsr0000012', visitSeq: null, visitScope: null })).toBe(true);
    expect(isRecoveryVisitOf({ timeSlot: 'BREAKDOWN', detailNo: null, visitSeq: 3, visitScope: 'Returning of Vehicle' })).toBe(true);
  });

  it('a later scope on a recovery job, and any detailing job, are not', () => {
    expect(isRecoveryVisitOf({ timeSlot: 'BREAKDOWN', detailNo: null, visitSeq: 2, visitScope: 'Servicing' })).toBe(false);
    expect(isRecoveryVisitOf({ timeSlot: '0930', detailNo: 'CRSVC0000001', visitSeq: 1, visitScope: 'Close Rental' })).toBe(false);
  });

  it('Action Taken is never required on a detailing visit; a recovery visit keeps the rules as set', () => {
    const detailing = scopeActionTaken(DEFAULT_FORM_RULES, false);
    expect(isRequired(detailing, 'mobile-detailing-job', 'actionTaken', true)).toBe(false);
    expect(isRequired(detailing, 'mobile-detailing-job', 'jobPic', false)).toBe(true);
    expect(isRequired(detailing, 'mobile-breakdown-report', 'actionTaken', false)).toBe(true);
    expect(scopeActionTaken(DEFAULT_FORM_RULES, true)).toBe(DEFAULT_FORM_RULES);
    expect(isRequired(scopeActionTaken(undefined, false), 'mobile-detailing-job', 'actionTaken', true)).toBe(false);
    expect(DEFAULT_FORM_RULES['mobile-detailing-job'].actionTaken).toBe(true);
  });
});
