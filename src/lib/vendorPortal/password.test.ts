import { describe, it, expect } from 'vitest';
import { passwordProblems, MIN_PASSWORD_LENGTH, MAX_PASSWORD_BYTES, isPasswordTooLong } from './password';

describe('passwordProblems', () => {
  it('accepts a long passphrase', () => {
    expect(passwordProblems('Tyre-Shop-Ubi-2026!', 'ahmad@abc.sg')).toEqual([]);
  });
  it('rejects short, username-based and common passwords', () => {
    expect(passwordProblems('short1!', 'a@b.sg')).toContain(`At least ${MIN_PASSWORD_LENGTH} characters`);
    expect(passwordProblems('ahmad@abc.sg-123', 'ahmad@abc.sg')).toContain('Must not contain your username');
    expect(passwordProblems('password1234', 'x@y.sg')).toContain('Too common — choose another');
  });
  it('rejects leading/trailing spaces', () => {
    expect(passwordProblems('Tyre-Shop-Ubi-2026! ', 'x@y.sg')).toContain('Must not start or end with a space');
  });
  it('ignores short local-parts to avoid false positives', () => {
    expect(passwordProblems('abacus-garage-2026', 'ab@x.sg')).toEqual([]);
  });
});

describe('max length (bcrypt 72-byte limit)', () => {
  it('accepts exactly 72 bytes and rejects 73', () => {
    expect(MAX_PASSWORD_BYTES).toBe(72);
    expect(isPasswordTooLong('a'.repeat(72))).toBe(false);
    expect(isPasswordTooLong('a'.repeat(73))).toBe(true);
  });

  it('counts UTF-8 bytes, not characters', () => {
    expect(isPasswordTooLong('é'.repeat(36))).toBe(false);
    expect(isPasswordTooLong('é'.repeat(37))).toBe(true);
  });

  it('reports only the length problem when too long', () => {
    expect(passwordProblems('x' + 'ahmad'.repeat(20), 'ahmad')).toEqual(['At most 72 bytes (about 72 characters)']);
  });
});
