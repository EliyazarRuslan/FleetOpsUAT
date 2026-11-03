import { describe, expect, it } from 'vitest';
import { forgetSavedNrics, fromServerForm, patchForm, typedNrics } from './draft';

const server = {
  origin: { kind: 'JOB', id: 'j1' },
  driver: { name: 'Tan', nricMasked: 'S****567D' },
  conditions: { weather: 'RAINY', passengers: [{ id: 'p1', name: 'Lim', nricMasked: 'S****111A' }] },
  parties: { thirdParties: [{ id: 't1', plate: 'SKA1B', nricMasked: 'T****567J' }], injured: [], notes: 'x' },
};

describe('fromServerForm', () => {
  it('splits masks out and drops server-only keys', () => {
    const { form, masks } = fromServerForm(server);
    expect(masks).toEqual({ driver: 'S****567D', 'passengers:p1': 'S****111A', 'thirdParties:t1': 'T****567J' });
    expect(JSON.stringify(form)).not.toContain('nricMasked');
    expect(form).not.toHaveProperty('origin');
    expect(form.parties?.notes).toBe('x');
  });
});

describe('patchForm', () => {
  const typed = () => {
    const { form } = fromServerForm(server);
    return {
      ...form,
      driver: { ...form.driver, nric: 'S1234567D' },
      parties: { ...form.parties, thirdParties: [{ id: 't1', plate: 'SKA1B', driverNric: 'T1234567J' }] },
    };
  };

  it('queue-bound bodies carry no NRIC at all', () => {
    const body = JSON.stringify(patchForm(typed(), false));
    expect(body).not.toContain('S1234567D');
    expect(body).not.toContain('T1234567J');
    expect(body).not.toMatch(/"(nric|driverNric)"/);
  });

  it('live bodies carry the typed NRICs, never blanks', () => {
    const live = patchForm(typed(), true);
    expect(live.driver?.nric).toBe('S1234567D');
    expect(live.parties?.thirdParties?.[0].driverNric).toBe('T1234567J');
    const blank = patchForm({ driver: { name: 'x', nric: '' } }, true);
    expect(blank.driver).not.toHaveProperty('nric');
  });
});

describe('typedNrics / forgetSavedNrics', () => {
  it('after a live save the phone keeps only masks', () => {
    const form = { driver: { name: 'Tan', nric: 'S1234567D' }, parties: { injured: [{ id: 'i1', name: 'Ali', nric: 'T1234567J' }] } };
    const saved = typedNrics(form);
    expect(saved).toEqual({ driver: 'S1234567D', 'injured:i1': 'T1234567J' });
    const out = forgetSavedNrics(form, {}, saved);
    expect(JSON.stringify(out.form)).not.toMatch(/S1234567D|T1234567J/);
    expect(out.masks).toEqual({ driver: 'S****567D', 'injured:i1': 'T****567J' });
  });

  it('a value retyped while the save was in flight is kept', () => {
    const form = { driver: { name: 'Tan', nric: 'S7654321A' } };
    expect(forgetSavedNrics(form, {}, { driver: 'S1234567D' }).form.driver?.nric).toBe('S7654321A');
  });
});
