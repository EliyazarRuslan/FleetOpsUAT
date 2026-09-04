import { describe, it, expect } from 'vitest';
import { isRouteDenied, topLevelHref, GUARDED_HREFS } from './access-rules';

describe('topLevelHref', () => {
  it('reduces nested routes to their top-level segment', () => {
    expect(topLevelHref('/fleet')).toBe('/fleet');
    expect(topLevelHref('/fleet/SBA1234X/keys')).toBe('/fleet');
    expect(topLevelHref('/')).toBe('/');
  });
});

describe('isRouteDenied — legacy mode', () => {
  it('replicates the removed proxy role map', () => {
    expect(isRouteDenied({ pathname: '/analytics', mode: 'legacy', granted: [], roles: ['cce'] })).toBe(true);
    expect(isRouteDenied({ pathname: '/analytics', mode: 'legacy', granted: [], roles: ['finance'] })).toBe(false);
    expect(isRouteDenied({ pathname: '/traffic', mode: 'legacy', granted: [], roles: ['traffic_controller'] })).toBe(false);
    expect(isRouteDenied({ pathname: '/workshop', mode: 'legacy', granted: [], roles: ['cce'] })).toBe(true);
    expect(isRouteDenied({ pathname: '/wash-jobs', mode: 'legacy', granted: [], roles: ['wash_vendor'] })).toBe(false);
    expect(isRouteDenied({ pathname: '/recoveries', mode: 'legacy', granted: [], roles: ['recovery_team'] })).toBe(false);
  });

  it('honours the union across multiple roles, as the proxy did', () => {
    expect(isRouteDenied({ pathname: '/traffic', mode: 'legacy', granted: [], roles: ['cce', 'traffic_controller'] })).toBe(false);
  });

  it('covers nested routes under a protected path', () => {
    expect(isRouteDenied({ pathname: '/workshop/123', mode: 'legacy', granted: [], roles: ['cce'] })).toBe(true);
  });

  it('leaves every other route alone, ignoring nav grants', () => {
    expect(isRouteDenied({ pathname: '/fleet', mode: 'legacy', granted: [], roles: ['cce'] })).toBe(false);
    expect(isRouteDenied({ pathname: '/incentives', mode: 'legacy', granted: [], roles: [] })).toBe(false);
  });

  it('blocks nothing before the policy mode is known', () => {
    expect(isRouteDenied({ pathname: '/fleet', mode: undefined, granted: [], roles: [] })).toBe(false);
  });
});

describe('isRouteDenied — v2 mode', () => {
  it('allows only granted hrefs and ignores the held roles', () => {
    expect(isRouteDenied({ pathname: '/fleet', mode: 'v2', granted: ['/fleet'], roles: [] })).toBe(false);
    expect(isRouteDenied({ pathname: '/fleet/SBA1234X', mode: 'v2', granted: ['/fleet'], roles: [] })).toBe(false);
    expect(isRouteDenied({ pathname: '/fleet', mode: 'v2', granted: [], roles: ['branch_manager'] })).toBe(true);
  });

  it('denies a guarded route the legacy proxy would have allowed', () => {
    expect(isRouteDenied({ pathname: '/analytics', mode: 'v2', granted: [], roles: ['finance'] })).toBe(true);
  });

  it('leaves routes outside the catalog ungated', () => {
    expect(GUARDED_HREFS.has('/change-password')).toBe(false);
    expect(isRouteDenied({ pathname: '/change-password', mode: 'v2', granted: [], roles: [] })).toBe(false);
    expect(isRouteDenied({ pathname: '/', mode: 'v2', granted: [], roles: [] })).toBe(false);
  });

  it('gates every href the policy can grant', () => {
    expect(GUARDED_HREFS.has('/command-center')).toBe(true);
    expect(GUARDED_HREFS.has('/management-dashboard')).toBe(true);
    // /dashboards is only a redirect now — the page it lands on is the gated one.
    expect(GUARDED_HREFS.has('/dashboards')).toBe(false);
    expect(GUARDED_HREFS.has('/settings')).toBe(true);
  });
});
