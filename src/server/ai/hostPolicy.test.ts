import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkEndpoint, describeHostPolicy, isUrlAllowed, loadHostPolicy, normaliseEndpoint, parseHostList } from './hostPolicy';

afterEach(() => vi.unstubAllEnvs());

describe('loadHostPolicy', () => {
  it('defaults to the OpenAI and Anthropic hosts only', () => {
    vi.stubEnv('FLEETOPS_AI_ALLOWED_HOSTS', '');
    expect(describeHostPolicy(loadHostPolicy())).toEqual(['api.openai.com', 'api.anthropic.com']);
    expect(checkEndpoint('openai_compatible', 'https://gbai.goldbell.com.sg/api').ok).toBe(false);
  });

  it('reads the env list at call time and ignores wildcard entries with a warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubEnv('FLEETOPS_AI_ALLOWED_HOSTS', 'GBAI.goldbell.com.sg., *.Example.com., llm.internal:8443, *.goldbell.com.sg:443');
    expect(describeHostPolicy(loadHostPolicy())).toEqual(['gbai.goldbell.com.sg', 'llm.internal:8443']);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(String(warn.mock.calls[0][0])).toMatch(/ignoring invalid FLEETOPS_AI_ALLOWED_HOSTS entry/);
    warn.mockRestore();
  });
});

describe('checkEndpoint', () => {
  const policy = parseHostList('api.openai.com,api.anthropic.com,gbai.goldbell.com.sg,llm.internal:8443,10.1.2.3');

  it('accepts an allowlisted host and normalises trailing slashes', () => {
    expect(checkEndpoint('openai', 'https://api.openai.com/v1///', policy)).toEqual({ ok: true, endpoint: 'https://api.openai.com/v1' });
    expect(checkEndpoint('openai_compatible', 'https://GBAI.goldbell.com.sg/api/', policy)).toEqual({ ok: true, endpoint: 'https://gbai.goldbell.com.sg/api' });
  });

  it('uses default endpoints when blank and requires one for compatible', () => {
    expect(checkEndpoint('openai', '', policy)).toEqual({ ok: true, endpoint: 'https://api.openai.com/v1' });
    expect(checkEndpoint('anthropic', '  ', policy)).toEqual({ ok: true, endpoint: 'https://api.anthropic.com' });
    const r = checkEndpoint('openai_compatible', '', policy);
    expect(r.ok).toBe(false);
  });

  it('matches exact hosts only: no subdomains, parent domains or look-alikes', () => {
    expect(checkEndpoint('openai_compatible', 'https://gbai.goldbell.com.sg/api', policy).ok).toBe(true);
    expect(checkEndpoint('openai_compatible', 'https://other.goldbell.com.sg/api', policy).ok).toBe(false);
    expect(checkEndpoint('openai_compatible', 'https://x.gbai.goldbell.com.sg/api', policy).ok).toBe(false);
    expect(checkEndpoint('openai_compatible', 'https://goldbell.com.sg/api', policy).ok).toBe(false);
    expect(checkEndpoint('openai_compatible', 'https://evilgoldbell.com.sg/api', policy).ok).toBe(false);
    expect(checkEndpoint('openai_compatible', 'https://goldbell.com.sg.evil.com/api', policy).ok).toBe(false);
  });

  it('rejects a non-listed host and names the env var, not a key', () => {
    const r = checkEndpoint('openai_compatible', 'https://evil.example.org/v1', policy);
    expect(r).toEqual({ ok: false, reason: 'evil.example.org is not an approved AI host. Add it to FLEETOPS_AI_ALLOWED_HOSTS.' });
  });

  it.each([
    ['http (non-https)', 'http://api.openai.com/v1'],
    ['userinfo', 'https://user:pw@api.openai.com/v1'],
    ['userinfo host swap', 'https://api.openai.com@evil.example.org/v1'],
    ['backslash trick', 'https://api.openai.com\\@evil.example.org/v1'],
    ['query', 'https://api.openai.com/v1?x=1'],
    ['fragment', 'https://api.openai.com/v1#frag'],
    ['IP literal not listed', 'https://192.168.1.10/v1'],
    ['IPv6 literal', 'https://[::1]/v1'],
    ['non-listed port', 'https://api.openai.com:8443/v1'],
    ['unlisted port on a listed host', 'https://gbai.goldbell.com.sg:444/api'],
    ['over-long URL', `https://api.openai.com/${'a'.repeat(400)}`],
    ['ftp scheme', 'ftp://api.openai.com/v1'],
    ['not a URL', 'api.openai.com/v1'],
  ])('rejects %s', (_label, raw) => {
    expect(checkEndpoint('openai_compatible', raw, policy).ok).toBe(false);
  });

  it('accepts a listed port and a literally listed IP', () => {
    expect(checkEndpoint('openai_compatible', 'https://llm.internal:8443/v1', policy).ok).toBe(true);
    expect(checkEndpoint('openai_compatible', 'https://10.1.2.3/v1', policy).ok).toBe(true);
    expect(checkEndpoint('openai_compatible', 'https://llm.internal/v1', policy).ok).toBe(false);
  });

  it('allows http only for a listed localhost outside production', () => {
    const local = parseHostList('localhost:8080');
    expect(checkEndpoint('openai_compatible', 'http://localhost:8080/v1', local).ok).toBe(true);
    vi.stubEnv('NODE_ENV', 'production');
    expect(checkEndpoint('openai_compatible', 'http://localhost:8080/v1', local).ok).toBe(false);
  });
});

describe('wildcard entries are not supported', () => {
  it('parseHostList drops *.suffix entries, so subdomains are never allowed', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const p = parseHostList('*.goldbell.com.sg');
    expect(p.entries).toEqual([]);
    expect(isUrlAllowed(new URL('https://gbai.goldbell.com.sg/api'), p)).toBe(false);
    expect(isUrlAllowed(new URL('https://intranet.goldbell.com.sg/'), p)).toBe(false);
    warn.mockRestore();
  });
});

describe('isUrlAllowed', () => {
  const policy = parseHostList('api.openai.com');
  it('rejects userinfo even on an allowed host', () => {
    expect(isUrlAllowed(new URL('https://a:b@api.openai.com/v1'), policy)).toBe(false);
    expect(isUrlAllowed(new URL('https://api.openai.com/v1/chat/completions'), policy)).toBe(true);
    expect(isUrlAllowed(new URL('https://api.openai.com./v1'), policy)).toBe(true);
  });
});

describe('normaliseEndpoint', () => {
  it('keeps the path and drops default ports', () => {
    expect(normaliseEndpoint('openai', 'https://api.openai.com:443/v1/')).toEqual({ ok: true, endpoint: 'https://api.openai.com/v1' });
  });
});
