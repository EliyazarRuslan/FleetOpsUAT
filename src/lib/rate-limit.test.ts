import { describe, it, expect } from 'vitest';
import { checkRateLimit, peekRateLimit, resetRateLimit } from './rate-limit';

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

describe('checkRateLimit — custom limits', () => {
  it('honours a caller-supplied max per window', async () => {
    const key = `test:custom:${Date.now()}:${Math.random()}`;
    for (let i = 0; i < 8; i++) expect((await checkRateLimit(key, { max: 8 })).allowed).toBe(true);
    expect((await checkRateLimit(key, { max: 8 })).allowed).toBe(false);
  });
});

describe('checkRateLimit — policy isolation', () => {
  it('a custom policy never shares a counter with the default policy on the same key', async () => {
    const key = `test:isolation:${Date.now()}:${Math.random()}`;
    for (let i = 0; i < 5; i++) expect((await checkRateLimit(key)).allowed).toBe(true);
    expect((await checkRateLimit(key)).allowed).toBe(false);
    // Same caller key, custom policy: its own fresh window.
    expect((await checkRateLimit(key, { max: 60 })).remaining).toBe(59);
  });

  it('two custom policies on the same key are isolated too', async () => {
    const key = `test:isolation2:${Date.now()}:${Math.random()}`;
    for (let i = 0; i < 2; i++) expect((await checkRateLimit(key, { max: 2 })).allowed).toBe(true);
    expect((await checkRateLimit(key, { max: 2 })).allowed).toBe(false);
    expect((await checkRateLimit(key, { max: 2, windowMs: 1000 })).allowed).toBe(true);
    expect((await checkRateLimit(key, { max: 3 })).allowed).toBe(true);
  });

  it('default calls keep their exact key (explicit defaults are a different policy key, same limits)', async () => {
    const key = `test:defaultkey:${Date.now()}:${Math.random()}`;
    for (let i = 0; i < 5; i++) await checkRateLimit(key, {});
    expect((await checkRateLimit(key)).allowed).toBe(false);
  });
});

describe('peekRateLimit / resetRateLimit', () => {
  it('peeking never increments', async () => {
    const key = `peek-${Math.random()}`;
    for (let i = 0; i < 10; i++) expect((await peekRateLimit(key, { max: 2 })).allowed).toBe(true);
  });
  it('refuses once max hits are recorded, for the same policy', async () => {
    const key = `peek-${Math.random()}`;
    await checkRateLimit(key, { max: 2 });
    expect((await peekRateLimit(key, { max: 2 })).allowed).toBe(true);
    await checkRateLimit(key, { max: 2 });
    const r = await peekRateLimit(key, { max: 2 });
    expect(r.allowed).toBe(false);
    expect(r.resetIn).toBeGreaterThan(0);
    // A different policy is a different counter.
    expect((await peekRateLimit(key, { max: 3 })).allowed).toBe(true);
  });
  it('reset clears the counter', async () => {
    const key = `peek-${Math.random()}`;
    await checkRateLimit(key, { max: 1 });
    expect((await peekRateLimit(key, { max: 1 })).allowed).toBe(false);
    await resetRateLimit(key, { max: 1 });
    expect((await peekRateLimit(key, { max: 1 })).allowed).toBe(true);
  });
});
