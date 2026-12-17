import { afterEach, describe, expect, it, vi } from 'vitest';
import { agreementSigningEnabled, agreementSigningEnabledInBrowserBundle } from './flag';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('agreement signing flags', () => {
  it.each(['true', '1', 'yes', 'on', ' ON '])('enables signing for %s', (value) => {
    vi.stubEnv('AGREEMENT_SIGNING_ENABLED', value);
    vi.stubEnv('NEXT_PUBLIC_AGREEMENT_SIGNING_ENABLED', value);
    expect(agreementSigningEnabled()).toBe(true);
    expect(agreementSigningEnabledInBrowserBundle()).toBe(true);
  });

  it.each([undefined, '0', 'false'])('keeps the server off for %s even with the public flag on', (value) => {
    vi.stubEnv('AGREEMENT_SIGNING_ENABLED', value);
    vi.stubEnv('NEXT_PUBLIC_AGREEMENT_SIGNING_ENABLED', 'yes');
    expect(agreementSigningEnabled()).toBe(false);
    expect(agreementSigningEnabledInBrowserBundle()).toBe(true);
  });

  it('uses only the public flag in client components and in a browser', () => {
    vi.stubEnv('AGREEMENT_SIGNING_ENABLED', 'true');
    vi.stubEnv('NEXT_PUBLIC_AGREEMENT_SIGNING_ENABLED', undefined);
    expect(agreementSigningEnabledInBrowserBundle()).toBe(false);
    vi.stubGlobal('window', {});
    expect(agreementSigningEnabled()).toBe(false);
    vi.stubEnv('NEXT_PUBLIC_AGREEMENT_SIGNING_ENABLED', '1');
    expect(agreementSigningEnabled()).toBe(true);
  });
});
