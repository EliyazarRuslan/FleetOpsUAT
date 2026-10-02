import { describe, it, expect } from 'vitest';
import { effectiveRules } from '@/lib/formRules/catalog';
import { INITIAL_BREAKDOWN_STATE, toRichNotes, validateBreakdown } from './types';

const filled = {
  ...INITIAL_BREAKDOWN_STATE,
  callTakenBy: 'Ravi', model: 'Hiace', company: 'ACME', location: 'PIE', breakdownDetails: 'Flat tyre',
  actionTaken: 'Changed to spare', remarks: 'ok', replacementNeeded: false as boolean | null,
};

describe('validateBreakdown with required-field rules', () => {
  it('defaults: Action Taken is required, Workshop is not', () => {
    const errors = validateBreakdown({ ...filled, actionTaken: '  ', workshop: '' });
    expect(errors).toEqual({ actionTaken: 'Required' });
  });

  it('admin can make Action Taken optional and Workshop required', () => {
    const rules = effectiveRules({ 'mobile-breakdown-report': { actionTaken: false, workshop: true } });
    expect(validateBreakdown({ ...filled, actionTaken: '', workshop: '' }, rules)).toEqual({ workshop: 'Required' });
    expect(validateBreakdown({ ...filled, actionTaken: '', workshop: 'Esteem' }, rules)).toEqual({});
  });

  it('locked Job Type stays required even if an override says otherwise', () => {
    const rules = effectiveRules({ 'mobile-breakdown-report': { jobType: false } });
    expect(validateBreakdown({ ...filled, jobType: '' }, rules)).toEqual({ jobType: 'Required' });
  });

  it('unanswered Replacement Needed is blank; overtime half-pair still blocks', () => {
    const errors = validateBreakdown({ ...filled, replacementNeeded: null, overtimeStart: '18:00' });
    expect(errors.replacementNeeded).toBe('Required');
    expect(errors.overtimeStart).toBeTruthy();
  });

  it('rich notes carry actionTaken (null when blank)', () => {
    expect(toRichNotes(filled, 'A1').actionTaken).toBe('Changed to spare');
    expect(toRichNotes({ ...filled, actionTaken: '  ' }, 'A1').actionTaken).toBeNull();
  });
});
