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

describe('checkRateLimit — custom { max, windowMs }', () => {
  it('honours a larger max', async () => {
    const key = `test:max:${Date.now()}:${Math.random()}`;
    for (let i = 0; i < 15; i++) {
      expect((await checkRateLimit(key, { max: 15 })).allowed).toBe(true);
    }
    const blocked = await checkRateLimit(key, { max: 15 });
    expect(blocked).toMatchObject({ allowed: false, justTripped: true });
  });

  it('honours a custom window', async () => {
    const key = `test:window:${Date.now()}:${Math.random()}`;
    const first = await checkRateLimit(key, { max: 1, windowMs: 60_000 });
    expect(first.resetIn).toBe(60_000);
    expect((await checkRateLimit(key, { max: 1, windowMs: 60_000 })).allowed).toBe(false);
  });
});
