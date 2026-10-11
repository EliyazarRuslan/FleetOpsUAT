import { describe, expect, it } from 'vitest';
import { requesterDisplaySql, requesterJoinSql, userDisplayNameSql } from './userDisplaySql';

describe('userDisplayNameSql', () => {
  it('prefers a trimmed, non-blank full_name and falls back to email', () => {
    expect(userDisplayNameSql('u')).toBe("COALESCE(NULLIF(LTRIM(RTRIM(u.full_name)), ''), u.email)");
  });

  it('rejects aliases that are not plain identifiers', () => {
    expect(() => userDisplayNameSql('u; DROP TABLE users')).toThrow();
  });
});

describe('requesterDisplaySql', () => {
  it('resolves a stored numeric user id via the joined user, else keeps the stored text', () => {
    expect(requesterDisplaySql('j.reopen_requested_by', 'ru')).toBe(
      "COALESCE(NULLIF(LTRIM(RTRIM(ru.full_name)), ''), ru.email, NULLIF(LTRIM(RTRIM(j.reopen_requested_by)), ''))",
    );
  });

  it('builds a join that only matches when the stored value is an integer id', () => {
    expect(requesterJoinSql('j.reopen_requested_by', 'ru')).toBe(
      'LEFT JOIN users ru ON ru.id = TRY_CAST(j.reopen_requested_by AS INT)',
    );
  });

  it('rejects unsafe column references', () => {
    expect(() => requesterDisplaySql('j.x) --', 'ru')).toThrow();
    expect(() => requesterJoinSql('j.x', 'r u')).toThrow();
  });
});
