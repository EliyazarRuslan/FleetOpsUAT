import { describe, expect, it } from 'vitest';
import { EMPTY_FORM } from '../_components/types';
import { EMPTY_CLAIM, buildCreatePayload } from './createPayload';

describe('buildCreatePayload', () => {
  it('trims the plate, drops blank optional fields, keeps claim/OT in the draft', () => {
    const claim = { ...EMPTY_CLAIM(), claim25: true, overtimeStart: '18:00', overtimeEnd: '19:00', overtimeReason: ' late ' };
    const p = buildCreatePayload({
      form: { ...EMPTY_FORM, vehicleNumber: ' SKA1 ', company: ' ACME ', location: '' },
      joinedScope: 'Tow',
      cleanPairs: [{ workshop: 'MV', scope: 'Tow' }],
      claim,
      replacement: 'NONE',
      assignee: '',
    });
    expect(p).toMatchObject({ vehicleNumber: 'SKA1', scope: 'Tow', company: 'ACME', replacementDecision: 'NONE' });
    expect(p).not.toHaveProperty('location');
    expect(p).not.toHaveProperty('assignToMobileUserId');
    expect(p.draft).toMatchObject({ claim25: true, overtimeStart: '18:00', overtimeEnd: '19:00', overtimeReason: 'late' });
  });

  it('assigns only when someone is picked', () => {
    const p = buildCreatePayload({
      form: { ...EMPTY_FORM, vehicleNumber: 'X' }, joinedScope: 'a', cleanPairs: [], claim: EMPTY_CLAIM(), replacement: 'NEEDED', assignee: 'u1',
    });
    expect(p.assignToMobileUserId).toBe('u1');
    expect(p.draft).not.toHaveProperty('overtimeStart');
  });
});
