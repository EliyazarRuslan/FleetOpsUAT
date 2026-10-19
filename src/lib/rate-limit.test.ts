import { describe, it, expect } from 'vitest';
import { checkRateLimit } from './rate-limit';

// NODE_ENV=test (set by vitest) routes checkRateLimit through the in-memory
// path — no live Redis required.

describe('checkRateLimit — justTripped', () => {
  it('is false on every allowed hit, true only on the first blocked hit, false again after', async () => {
    const key = `test:justTripped:${Date.now()}:${Math.random()}`;

    for (let i = 0; i < 5; i++) {
      const result = await checkRateLimit(key);
      expect(result.allowed).toBe(true);
      expect(result.justTripped).toBe(false);
    }

    const sixth = await checkRateLimit(key);
    expect(sixth.allowed).toBe(false);
    expect(sixth.justTripped).toBe(true);

    const seventh = await checkRateLimit(key);
    expect(seventh.allowed).toBe(false);
    expect(seventh.justTripped).toBe(false);
  });
});

describe('checkRateLimit — custom limits', () => {
  it('honours a caller-supplied max per window', async () => {
    const key = `test:custom:${Date.now()}:${Math.random()}`;
    for (let i = 0; i < 8; i++) expect((await checkRateLimit(key, { max: 8 })).allowed).toBe(true);
    expect((await checkRateLimit(key, { max: 8 })).allowed).toBe(false);
  });
});
