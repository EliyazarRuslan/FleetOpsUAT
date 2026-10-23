import { afterEach, describe, expect, it, vi } from 'vitest';
import { accidentSasEnabled } from './flag';

afterEach(() => vi.unstubAllEnvs());

describe('accidentSasEnabled', () => {
  it('is off by default', () => {
    vi.stubEnv('ACCIDENT_SAS_ENABLED', '');
    expect(accidentSasEnabled()).toBe(false);
  });

  it.each(['1', 'true', 'TRUE', ' yes ', 'on'])('is on for %j', (v) => {
    vi.stubEnv('ACCIDENT_SAS_ENABLED', v);
    expect(accidentSasEnabled()).toBe(true);
  });

  it.each(['0', 'false', 'off', 'enabled'])('is off for %j', (v) => {
    vi.stubEnv('ACCIDENT_SAS_ENABLED', v);
    expect(accidentSasEnabled()).toBe(false);
  });
});

describe('accidentSasEnabledInBrowserBundle', () => {
  it('reads only the public flag (same answer on server and client)', async () => {
    const { accidentSasEnabledInBrowserBundle } = await import('./flag');
    vi.stubEnv('ACCIDENT_SAS_ENABLED', 'true');
    vi.stubEnv('NEXT_PUBLIC_ACCIDENT_SAS_ENABLED', '');
    expect(accidentSasEnabledInBrowserBundle()).toBe(false);
    vi.stubEnv('NEXT_PUBLIC_ACCIDENT_SAS_ENABLED', 'on');
    expect(accidentSasEnabledInBrowserBundle()).toBe(true);
  });
});
