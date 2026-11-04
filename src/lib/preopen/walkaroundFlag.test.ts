import { afterEach, describe, expect, it, vi } from 'vitest';
import { walkaroundSetEnabled, walkaroundSetEnabledInBrowserBundle } from './walkaroundFlag';

afterEach(() => vi.unstubAllEnvs());

const serverFlags = (damage: string, preopen: string) => {
  vi.stubEnv('DAMAGE_BILLING_ENABLED', damage);
  vi.stubEnv('PREOPEN_QC_ENABLED', preopen);
};

const browserFlags = (damage: string, preopen: string) => {
  vi.stubEnv('NEXT_PUBLIC_DAMAGE_BILLING_ENABLED', damage);
  vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', preopen);
};

describe('walkaroundSetEnabled', () => {
  it('is off with both damage billing and pre-open off', () => {
    serverFlags('', '');
    expect(walkaroundSetEnabled()).toBe(false);
  });

  it.each([
    ['true', ''],
    ['', 'true'],
    ['true', 'true'],
  ])('is on with damage billing %j or pre-open %j', (damage, preopen) => {
    serverFlags(damage, preopen);
    expect(walkaroundSetEnabled()).toBe(true);
  });
});

describe('walkaroundSetEnabledInBrowserBundle', () => {
  it('reads only the public flags', () => {
    serverFlags('true', 'true');
    browserFlags('', '');
    expect(walkaroundSetEnabledInBrowserBundle()).toBe(false);
  });

  it.each([
    ['on', ''],
    ['', 'on'],
  ])('is on with public damage billing %j or public pre-open %j', (damage, preopen) => {
    serverFlags('', '');
    browserFlags(damage, preopen);
    expect(walkaroundSetEnabledInBrowserBundle()).toBe(true);
  });
});
