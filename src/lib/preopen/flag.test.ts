import { afterEach, describe, expect, it, vi } from 'vitest';
import { preopenQcEnabled } from './flag';

afterEach(() => vi.unstubAllEnvs());

describe('preopenQcEnabled', () => {
  it('is off by default', () => {
    vi.stubEnv('PREOPEN_QC_ENABLED', '');
    expect(preopenQcEnabled()).toBe(false);
  });

  it.each(['1', 'true', 'TRUE', ' yes ', 'on'])('is on for %j', (v) => {
    vi.stubEnv('PREOPEN_QC_ENABLED', v);
    expect(preopenQcEnabled()).toBe(true);
  });

  it.each(['0', 'false', 'off', 'enabled'])('is off for %j', (v) => {
    vi.stubEnv('PREOPEN_QC_ENABLED', v);
    expect(preopenQcEnabled()).toBe(false);
  });
});

describe('preopenQcEnabledInBrowserBundle', () => {
  it('reads only the public flag (same answer on server and client)', async () => {
    const { preopenQcEnabledInBrowserBundle } = await import('./flag');
    vi.stubEnv('PREOPEN_QC_ENABLED', 'true');
    vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', '');
    expect(preopenQcEnabledInBrowserBundle()).toBe(false);
    vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', 'on');
    expect(preopenQcEnabledInBrowserBundle()).toBe(true);
  });
});
