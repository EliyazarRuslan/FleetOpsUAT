import { afterEach, describe, expect, it, vi } from 'vitest';
import { damageBillingEnabled } from './flag';

afterEach(() => vi.unstubAllEnvs());

describe('damageBillingEnabled', () => {
  it('is off by default', () => {
    vi.stubEnv('DAMAGE_BILLING_ENABLED', '');
    expect(damageBillingEnabled()).toBe(false);
  });

  it.each(['1', 'true', 'TRUE', ' yes ', 'on'])('is on for %j', (v) => {
    vi.stubEnv('DAMAGE_BILLING_ENABLED', v);
    expect(damageBillingEnabled()).toBe(true);
  });

  it.each(['0', 'false', 'off', 'enabled'])('is off for %j', (v) => {
    vi.stubEnv('DAMAGE_BILLING_ENABLED', v);
    expect(damageBillingEnabled()).toBe(false);
  });
});

describe('damageBillingEnabledInBrowserBundle', () => {
  it('reads only the public flag (same answer on server and client)', async () => {
    const { damageBillingEnabledInBrowserBundle } = await import('./flag');
    vi.stubEnv('DAMAGE_BILLING_ENABLED', 'true');
    vi.stubEnv('NEXT_PUBLIC_DAMAGE_BILLING_ENABLED', '');
    expect(damageBillingEnabledInBrowserBundle()).toBe(false);
    vi.stubEnv('NEXT_PUBLIC_DAMAGE_BILLING_ENABLED', 'on');
    expect(damageBillingEnabledInBrowserBundle()).toBe(true);
  });
});
