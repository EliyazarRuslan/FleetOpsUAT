import { describe, it, expect } from 'vitest';
import { passwordProblems, MIN_PASSWORD_LENGTH } from './password';

describe('passwordProblems', () => {
  it('accepts a long passphrase', () => {
    expect(passwordProblems('Tyre-Shop-Ubi-2026!', 'ahmad@abc.sg')).toEqual([]);
  });
  it('rejects short, username-based and common passwords', () => {
    expect(passwordProblems('short1!', 'a@b.sg')).toContain(`At least ${MIN_PASSWORD_LENGTH} characters`);
    expect(passwordProblems('ahmad@abc.sg-123', 'ahmad@abc.sg')).toContain('Must not contain your username');
    expect(passwordProblems('password1234', 'x@y.sg')).toContain('Too common — choose another');
  });
  it('counts length after trimming trailing spaces', () => {
    expect(passwordProblems('elevenchars   ', 'x@y.sg')).toContain(`At least ${MIN_PASSWORD_LENGTH} characters`);
  });
  it('ignores short local-parts to avoid false positives', () => {
    expect(passwordProblems('abacus-garage-2026', 'ab@x.sg')).toEqual([]);
  });
});
