import { describe, expect, it } from 'vitest';
import { SETTINGS_NAV, matchesSettingsQuery } from './settingsNav';

const item = (id: string) => SETTINGS_NAV.find((i) => i.id === id)!;

describe('matchesSettingsQuery', () => {
  it('matches everything on an empty query', () => {
    expect(matchesSettingsQuery(item('users'), '  ')).toBe(true);
  });
  it('matches the label case-insensitively', () => {
    expect(matchesSettingsQuery(item('audit-log'), 'AUDIT')).toBe(true);
  });
  it('matches a section by what it configures, not only its name', () => {
    expect(matchesSettingsQuery(item('access-control'), 'permission')).toBe(true);
    expect(matchesSettingsQuery(item('scheduled-jobs'), 'cron')).toBe(true);
    expect(matchesSettingsQuery(item('users'), 'password')).toBe(true);
    expect(matchesSettingsQuery(item('approvals'), 'quotation')).toBe(true);
  });
  it('needs every word to match somewhere', () => {
    expect(matchesSettingsQuery(item('users'), 'reset password')).toBe(true);
    expect(matchesSettingsQuery(item('users'), 'password cron')).toBe(false);
  });
  it('gives every section at least three keywords', () => {
    for (const nav of SETTINGS_NAV) expect(nav.keywords.length, nav.id).toBeGreaterThanOrEqual(3);
  });
});
