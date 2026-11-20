import { describe, expect, it } from 'vitest';
import { HeldError, RejectedError, TransientError } from './errors';
import { HOLD_CODES, HOLD_REASON } from './types';

describe('HOLD_REASON', () => {
  it.each(HOLD_CODES)('%s has a plain-sentence reason with no code in it', (code) => {
    const text = HOLD_REASON[code];
    expect(text.trim().length).toBeGreaterThan(0);
    for (const c of HOLD_CODES) expect(text).not.toContain(c);
  });
});

describe('errors', () => {
  it('HeldError defaults its message to the hold reason', () => {
    const e = new HeldError('ASSET_NOT_FOUND');
    expect(e.message).toBe(HOLD_REASON.ASSET_NOT_FOUND);
    expect(e.code).toBe('ASSET_NOT_FOUND');
    expect(e).toBeInstanceOf(Error);
  });

  it('HeldError accepts a custom message', () => {
    expect(new HeldError('PLATE_MISSING', 'custom').message).toBe('custom');
  });

  it('TransientError and RejectedError are distinct Errors', () => {
    expect(new TransientError('x')).toBeInstanceOf(Error);
    expect(new RejectedError('x')).not.toBeInstanceOf(TransientError);
  });
});
