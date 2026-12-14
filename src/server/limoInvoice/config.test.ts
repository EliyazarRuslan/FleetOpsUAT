import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TIMEOUT_MS, limoInvoiceEndpoint, limoInvoiceMode } from './config';

afterEach(() => vi.unstubAllEnvs());

function stubLive(overrides: Record<string, string> = {}) {
  const env = {
    LIMO_MX_INVOICE_URL: 'https://mx.example.test/maximomif/oslc/script/GB_FLEETOPS_LIMOBILL',
    LIMO_MX_INVOICE_USER: 'fleetops',
    LIMO_MX_INVOICE_PASSWORD: 'p@ss:word',
    ...overrides,
  };
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
}

describe('limoInvoiceMode', () => {
  it('is off unless set to mock or live', () => {
    vi.stubEnv('LIMO_MX_INVOICE_MODE', '');
    expect(limoInvoiceMode()).toBe('off');
    vi.stubEnv('LIMO_MX_INVOICE_MODE', 'yes');
    expect(limoInvoiceMode()).toBe('off');
    vi.stubEnv('LIMO_MX_INVOICE_MODE', ' LIVE ');
    expect(limoInvoiceMode()).toBe('live');
    vi.stubEnv('LIMO_MX_INVOICE_MODE', 'mock');
    expect(limoInvoiceMode()).toBe('mock');
  });
});

describe('limoInvoiceEndpoint', () => {
  it('builds the MAXAUTH value from the user and password', () => {
    stubLive();
    const result = limoInvoiceEndpoint();
    expect(result.endpoint).not.toBeNull();
    expect(Buffer.from(result.endpoint!.maxAuth, 'base64').toString('utf8')).toBe('fleetops:p@ss:word');
    expect(result.endpoint!.timeoutMs).toBe(DEFAULT_TIMEOUT_MS);
  });

  it.each([
    ['plain http', 'http://mx.example.test/script'],
    ['not a URL', 'mx.example.test'],
    ['credentials in the URL', 'https://user:pw@mx.example.test/script'],
    ['empty', ''],
  ])('refuses a URL that is %s', (_label, url) => {
    stubLive({ LIMO_MX_INVOICE_URL: url });
    const result = limoInvoiceEndpoint();
    expect(result.endpoint).toBeNull();
    expect('reason' in result && result.reason).toContain('LIMO_MX_INVOICE_URL');
  });

  it('refuses when the user or password is missing, without echoing either', () => {
    stubLive({ LIMO_MX_INVOICE_PASSWORD: '' });
    const result = limoInvoiceEndpoint();
    expect(result.endpoint).toBeNull();
    expect('reason' in result && result.reason).not.toContain('fleetops');
  });

  it('keeps the timeout between 30 s and 5 min', () => {
    stubLive({ LIMO_MX_INVOICE_TIMEOUT_MS: '1000' });
    expect(limoInvoiceEndpoint().endpoint!.timeoutMs).toBe(30_000);
    stubLive({ LIMO_MX_INVOICE_TIMEOUT_MS: '99999999' });
    expect(limoInvoiceEndpoint().endpoint!.timeoutMs).toBe(300_000);
    stubLive({ LIMO_MX_INVOICE_TIMEOUT_MS: 'abc' });
    expect(limoInvoiceEndpoint().endpoint!.timeoutMs).toBe(DEFAULT_TIMEOUT_MS);
  });
});
