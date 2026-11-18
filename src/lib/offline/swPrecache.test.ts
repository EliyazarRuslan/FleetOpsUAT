import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COMPLETED_PATH, MOBILE_DETAIL_ROUTES } from '@/lib/mobile/routes';

/**
 * Every detail screen must be precached by the service worker, otherwise an
 * offline driver opening a job they never opened online is bounced back to
 * the assignments list. Keeps public/sw.js PRECACHE_ROUTES in step with the
 * route helpers.
 */
describe('service worker precache list', () => {
  const sw = readFileSync(resolve(process.cwd(), 'public/sw.js'), 'utf8');
  const block = sw.match(/const PRECACHE_ROUTES = \[([\s\S]*?)\];/)?.[1] ?? '';
  const precached = [...block.matchAll(/'([^']+)'/g)].map((m) => m[1]);

  it.each(MOBILE_DETAIL_ROUTES)('precaches %s', (route) => {
    expect(precached).toContain(route);
  });

  it('precaches the Completed jobs screen from the More sheet', () => {
    expect(precached).toContain(COMPLETED_PATH);
  });

  it('precaches the fallback screen', () => {
    expect(precached).toContain('/m/assignments');
  });
});
