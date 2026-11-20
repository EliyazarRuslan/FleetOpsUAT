import { describe, expect, it, vi } from 'vitest';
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

describe('damage rate card entry', () => {
  it.each([['true', true], ['', false]])('NEXT_PUBLIC_DAMAGE_BILLING_ENABLED=%j → listed %s (super_admin)', async (flag, listed) => {
    vi.resetModules();
    vi.stubEnv('NEXT_PUBLIC_DAMAGE_BILLING_ENABLED', flag);
    const { SETTINGS_NAV: nav } = await import('./settingsNav');
    const entry = nav.find((i) => i.id === 'damage-rates');
    expect(Boolean(entry)).toBe(listed);
    if (entry) expect(entry).toMatchObject({ role: 'super_admin', group: 'operations' });
    vi.unstubAllEnvs();
  });
});

describe('pre-open QC entry', () => {
  it.each([['true', true], ['', false]])('NEXT_PUBLIC_PREOPEN_QC_ENABLED=%j → listed %s (super_admin)', async (flag, listed) => {
    vi.resetModules();
    vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', flag);
    const { SETTINGS_NAV: nav } = await import('./settingsNav');
    const entry = nav.find((i) => i.id === 'preopen-qc');
    expect(Boolean(entry)).toBe(listed);
    if (entry) {
      expect(entry).toMatchObject({ role: 'super_admin', group: 'operations' });
      expect(entry.keywords).toEqual(expect.arrayContaining(['pre-open', 'qc', 'tyre', 'enforcement']));
    }
    vi.unstubAllEnvs();
  });
});

describe('maximo sync entry', () => {
  it.each([['true', true], ['', false]])('NEXT_PUBLIC_MAXIMO_SYNC_ENABLED=%j → listed %s (super_admin)', async (flag, listed) => {
    vi.resetModules();
    vi.stubEnv('NEXT_PUBLIC_MAXIMO_SYNC_ENABLED', flag);
    const { SETTINGS_NAV: nav } = await import('./settingsNav');
    const entry = nav.find((i) => i.id === 'maximo-sync');
    expect(Boolean(entry)).toBe(listed);
    if (entry) {
      expect(entry).toMatchObject({ label: 'Maximo Sync', role: 'super_admin', group: 'system' });
      expect(entry.keywords).toEqual(['maximo', 'work order', 'wo', 'sync', 'integration', 'retry']);
    }
    vi.unstubAllEnvs();
  });
});
