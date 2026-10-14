import { describe, expect, it } from 'vitest';
import { EMPTY_FORM } from '../_components/types';
import { EMPTY_CLAIM } from './createPayload';
import { deriveNewRecoverySections, type NewRecoveryInput } from './newRecoverySections';

const base: NewRecoveryInput = {
  form: EMPTY_FORM, joinedScope: '', replacement: null, claim: EMPTY_CLAIM(), otIncomplete: false, vehicleError: '', assigneeLabel: 'Me',
};

describe('deriveNewRecoverySections', () => {
  it('blank form: vehicle + situation need input; extras stay closed and optional', () => {
    const s = deriveNewRecoverySections(base);
    expect(s.vehicle.status).toBe('needs-input');
    expect(s.situation.status).toBe('needs-input');
    expect(s.extras).toMatchObject({ status: 'optional', defaultOpen: false });
    expect(s.assign.summary).toBe('Me');
  });

  it('filled dispatch data completes vehicle + situation with summaries', () => {
    const s = deriveNewRecoverySections({
      ...base, form: { ...EMPTY_FORM, vehicleNumber: 'SKA1', vehicleModel: 'Hilux', location: 'Tuas' }, joinedScope: 'Tow', replacement: 'NONE',
    });
    expect(s.vehicle).toMatchObject({ status: 'complete', summary: 'SKA1 · Hilux' });
    expect(s.situation).toMatchObject({ status: 'complete', summary: 'Tow · Tuas · No replacement' });
  });

  it('a half overtime pair opens the extras as an error; a plate rejection marks vehicle', () => {
    const s = deriveNewRecoverySections({ ...base, otIncomplete: true, vehicleError: 'Vehicle not found in fleet master' });
    expect(s.extras.status).toBe('error');
    expect(s.vehicle.status).toBe('error');
  });
});
