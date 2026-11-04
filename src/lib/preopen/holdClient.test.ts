import { describe, expect, it } from 'vitest';
import {
  PreOpenRequiredError, mobilePreOpenBlock, preOpenOverrideFields, throwIfPreOpenRequired,
} from './holdClient';

const BODY = {
  success: false,
  code: 'PREOPEN_REQUIRED',
  error: 'SBA1234A pre-open POC-2026-00012 is In prep — not QC-passed. Finish the pre-open QC or ask a manager to override.',
  plate: 'SBA1234A',
  checkId: 'c1',
  ref: 'POC-2026-00012',
  status: 'IN_PREP',
  kind: 'NOT_PASSED',
  canOverride: true,
};

describe('throwIfPreOpenRequired', () => {
  it('throws PreOpenRequiredError for a 409 PREOPEN_REQUIRED body', () => {
    try {
      throwIfPreOpenRequired({ status: 409 }, BODY);
      throw new Error('expected a throw');
    } catch (e) {
      expect(e).toBeInstanceOf(PreOpenRequiredError);
      const err = e as PreOpenRequiredError;
      expect(err.name).toBe('PreOpenRequiredError');
      expect(err.message).toBe(BODY.error);
      expect(err.conflict).toMatchObject({
        canOverride: true,
        state: { plate: 'SBA1234A', checkId: 'c1', ref: 'POC-2026-00012', status: 'IN_PREP', kind: 'NOT_PASSED' },
      });
    }
  });

  it('lets every other response through (accident hold, duplicate, other statuses)', () => {
    expect(() => throwIfPreOpenRequired({ status: 409 }, { code: 'ACCIDENT_HOLD' })).not.toThrow();
    expect(() => throwIfPreOpenRequired({ status: 409 }, { code: 'DUPLICATE_JOB' })).not.toThrow();
    expect(() => throwIfPreOpenRequired({ status: 500 }, BODY)).not.toThrow();
    expect(() => throwIfPreOpenRequired({ status: 409 }, null)).not.toThrow();
  });
});

describe('preOpenOverrideFields', () => {
  it('adds the override only when a reason is given', () => {
    expect(preOpenOverrideFields('Manager approved, QC tomorrow')).toEqual({
      preOpenOverride: { reason: 'Manager approved, QC tomorrow' },
    });
    expect(preOpenOverrideFields(null)).toEqual({});
    expect(preOpenOverrideFields(undefined)).toEqual({});
    expect(preOpenOverrideFields('')).toEqual({});
  });
});

describe('mobilePreOpenBlock', () => {
  it('returns the server message for a PREOPEN_REQUIRED error, else null', () => {
    const err = Object.assign(
      new Error('Ask the office to finish the pre-open QC for SBA1234A before handing it over.'),
      { status: 409, code: 'PREOPEN_REQUIRED' },
    );
    expect(mobilePreOpenBlock(err)).toBe(err.message);
    expect(mobilePreOpenBlock(Object.assign(new Error('x'), { status: 409, code: 'ACCIDENT_HOLD' }))).toBeNull();
    expect(mobilePreOpenBlock(new Error('plain'))).toBeNull();
    expect(mobilePreOpenBlock('nope')).toBeNull();
    expect(mobilePreOpenBlock(null)).toBeNull();
  });
});
