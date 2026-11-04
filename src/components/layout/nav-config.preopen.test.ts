import { afterEach, describe, expect, it, vi } from 'vitest';
import { PREOPEN_VIEW_ROLES } from '@/lib/preopen/permissions';

// The nav item is spread into NAV_ITEMS at module load, so each case re-imports
// the module under its own env (spec 2026-11-02 §9; HARD RULE 4: flag off = no new nav item).
async function navItems(flag: string | undefined) {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', flag ?? '');
  const { NAV_ITEMS } = await import('./nav-config');
  return NAV_ITEMS;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('Pre-Open QC nav item', () => {
  it('is absent while the flag is off or unset', async () => {
    expect((await navItems(undefined)).some((i) => i.href === '/pre-open')).toBe(false);
    expect((await navItems('0')).some((i) => i.href === '/pre-open')).toBe(false);
  });

  it('flag off leaves the nav exactly as before', async () => {
    const off = await navItems('false');
    const on = await navItems('true');
    expect(on.filter((i) => i.href !== '/pre-open')).toEqual(off);
  });

  it('is present under Fleet with the spec view roles while the flag is on', async () => {
    const item = (await navItems('true')).find((i) => i.href === '/pre-open');
    expect(item).toMatchObject({ label: 'Pre-Open QC', group: 'fleet' });
    expect(item?.roles).toEqual(['super_admin', ...PREOPEN_VIEW_ROLES]);
    // branch_manager is not a spec view role (open question 15): its API would answer 403.
    expect(item?.roles).not.toContain('branch_manager');
    // The public flag cannot see the schema: only GET /api/me/nav's list shows it (HARD RULE 4).
    expect(item?.serverGated).toBe(true);
  });

  it('keeps every nav icon distinct with the flag on', async () => {
    const icons = (await navItems('true')).map((i) => i.icon.replace(/[\s-]/g, ''));
    expect(new Set(icons).size).toBe(icons.length);
  });
});
