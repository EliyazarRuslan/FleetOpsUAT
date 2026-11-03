import { describe, expect, it } from 'vitest';
import { AccidentHoldError, holdOverrideFields, throwIfHoldConflict } from './holdClient';

describe('holdClient', () => {
  it('throws AccidentHoldError for a 409 ACCIDENT_HOLD body', () => {
    const body = { code: 'ACCIDENT_HOLD', error: 'SBA1A is on accident hold', plate: 'SBA1A', caseId: 'c1', canOverride: false };
    try {
      throwIfHoldConflict({ status: 409 }, body);
      throw new Error('expected a throw');
    } catch (e) {
      expect(e).toBeInstanceOf(AccidentHoldError);
      expect((e as AccidentHoldError).conflict).toMatchObject({ canOverride: false, hold: { plate: 'SBA1A', caseId: 'c1' } });
      expect((e as AccidentHoldError).message).toBe('SBA1A is on accident hold');
    }
  });

  it('lets every other response through', () => {
    expect(() => throwIfHoldConflict({ status: 409 }, { code: 'DUPLICATE_JOB' })).not.toThrow();
    expect(() => throwIfHoldConflict({ status: 500 }, { code: 'ACCIDENT_HOLD' })).not.toThrow();
  });

  it('adds the override only when a reason is given', () => {
    expect(holdOverrideFields('Manager approved it')).toEqual({ accidentHoldOverride: { reason: 'Manager approved it' } });
    expect(holdOverrideFields(null)).toEqual({});
    expect(holdOverrideFields('')).toEqual({});
  });
});

describe('mobileHoldBlock', () => {
  it('returns the server message for an ACCIDENT_HOLD error, else null', async () => {
    const { mobileHoldBlock } = await import('./holdClient');
    const err = Object.assign(new Error('SBA1A is on accident hold: case ACC-2026-00001 is Towed. Ask the office to clear the case or release the vehicle.'), { status: 409, code: 'ACCIDENT_HOLD' });
    expect(mobileHoldBlock(err)).toBe(err.message);
    expect(mobileHoldBlock(Object.assign(new Error('x'), { status: 409, code: 'DUPLICATE_JOB' }))).toBeNull();
    expect(mobileHoldBlock(new Error('plain'))).toBeNull();
    expect(mobileHoldBlock('nope')).toBeNull();
  });
});
