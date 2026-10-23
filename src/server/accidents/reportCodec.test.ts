import { randomBytes } from 'crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fullForm } from '@/lib/accidents/__fixtures__/sasForm';
import { sasDraftSchema } from '@/lib/accidents/sasForm';
import { EMPTY_STORED, maskedForm, mergeAndSeal, openForm, revealTarget } from './reportCodec';

beforeEach(() => {
  vi.stubEnv('ACCIDENT_PII_KEY', randomBytes(32).toString('base64'));
  vi.stubEnv('ACCIDENT_PII_KEY_ID', 'k1');
});

const draft = () => sasDraftSchema.parse(fullForm());

describe('mergeAndSeal', () => {
  it('never stores a clear NRIC; keeps masks and per-person enc tokens', () => {
    const { form, driver } = mergeAndSeal(EMPTY_STORED, null, draft(), 'r1');
    const json = JSON.stringify(form);
    expect(json).not.toContain('S1234567D');
    expect(json).not.toContain('T1234567J');
    expect(form.driver?.nricMasked).toBe('S****567D');
    expect(form.driver).not.toHaveProperty('nric');
    expect(driver?.keyId).toBe('k1');
    const tp = form.parties?.thirdParties?.[0];
    expect(tp?.nricMasked).toBe('T****567J');
    expect(tp?.enc?.nric).toMatch(/^k1\./);
    expect(tp).not.toHaveProperty('driverNric');
  });

  it('round-trips through openForm', () => {
    const { form, driver } = mergeAndSeal(EMPTY_STORED, null, draft(), 'r1');
    const clear = openForm(form, driver, 'r1');
    expect(clear.driver?.nric).toBe('S1234567D');
    expect(clear.parties?.thirdParties?.[0].driverNric).toBe('T1234567J');
    expect(clear).toEqual(draft());
  });

  it('a section without an NRIC keeps the stored one (clients only ever see masks)', () => {
    const first = mergeAndSeal(EMPTY_STORED, null, draft(), 'r1');
    const resent = draft();
    delete resent.driver!.nric;
    delete resent.parties!.thirdParties![0].driverNric;
    resent.driver!.name = 'Tan Ah Kow Jr';
    const second = mergeAndSeal(first.form, first.driver, { driver: resent.driver, parties: resent.parties }, 'r1');
    const clear = openForm(second.form, second.driver, 'r1');
    expect(clear.driver?.name).toBe('Tan Ah Kow Jr');
    expect(clear.driver?.nric).toBe('S1234567D');
    expect(clear.parties?.thirdParties?.[0].driverNric).toBe('T1234567J');
  });

  it('a blank NRIC clears it; a new value replaces it', () => {
    const first = mergeAndSeal(EMPTY_STORED, null, draft(), 'r1');
    const cleared = mergeAndSeal(first.form, first.driver, { driver: { nric: '' } }, 'r1');
    expect(cleared.driver).toBeNull();
    expect(cleared.form.driver?.nricMasked).toBeUndefined();
    const replaced = mergeAndSeal(first.form, first.driver, { driver: { nric: 'G1234567X' } }, 'r1');
    expect(openForm(replaced.form, replaced.driver, 'r1').driver?.nric).toBe('G1234567X');
  });

  it('sections not in the patch are kept as stored', () => {
    const first = mergeAndSeal(EMPTY_STORED, null, draft(), 'r1');
    const next = mergeAndSeal(first.form, first.driver, { sketch: { circumstances: 'Updated' } }, 'r1');
    expect(next.form.accident).toEqual(first.form.accident);
    expect(next.form.sketch).toEqual({ circumstances: 'Updated' });
  });

  it('a removed repeating person drops its NRIC with it', () => {
    const first = mergeAndSeal(EMPTY_STORED, null, draft(), 'r1');
    const next = mergeAndSeal(first.form, first.driver, { parties: { thirdParties: [] } }, 'r1');
    expect(JSON.stringify(next.form)).not.toContain('k1.');
  });

  it('tokens are bound to the report and the person', () => {
    const { form, driver } = mergeAndSeal(EMPTY_STORED, null, draft(), 'r1');
    expect(() => openForm(form, driver, 'r2')).toThrow();
    const swapped = structuredClone(form);
    swapped.parties!.injured = [{ ...swapped.parties!.injured![0], enc: swapped.parties!.thirdParties![0].enc }];
    expect(() => openForm(swapped, null, 'r1')).toThrow();
  });
});

describe('maskedForm', () => {
  it('strips every enc token and keeps the masks', () => {
    const { form } = mergeAndSeal(EMPTY_STORED, null, draft(), 'r1');
    const masked = maskedForm(form);
    expect(JSON.stringify(masked)).not.toContain('k1.');
    expect(masked.parties?.thirdParties?.[0].nricMasked).toBe('T****567J');
    expect(masked.driver?.nricMasked).toBe('S****567D');
  });
});

describe('revealTarget', () => {
  it('finds the driver or a person by id', () => {
    const { form, driver } = mergeAndSeal(EMPTY_STORED, null, draft(), 'r1');
    expect(revealTarget(form, driver, 'r1', { who: 'driver' })).toBe('S1234567D');
    expect(revealTarget(form, driver, 'r1', { who: 'thirdParty', id: 't1' })).toBe('T1234567J');
    expect(revealTarget(form, driver, 'r1', { who: 'passenger', id: 'p1' })).toBeNull();
    expect(revealTarget(form, driver, 'r1', { who: 'injured', id: 'missing' })).toBeNull();
  });
});
