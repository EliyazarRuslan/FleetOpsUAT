import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { parseHostList } from './hostPolicy';
import { ProviderEgressError, REDIRECT_MESSAGE, createProviderFetch, findEgressError } from './providerFetch';

describe('createProviderFetch', () => {
  const policy = parseHostList('api.openai.com');

  it('throws before the network for a non-allowlisted URL', async () => {
    const base = vi.fn();
    const f = createProviderFetch({ policy, timeoutMs: 1000 }, base as unknown as typeof fetch);
    await expect(f('https://evil.example.org/v1/chat/completions')).rejects.toBeInstanceOf(ProviderEgressError);
    await expect(f('https://u:p@api.openai.com/v1')).rejects.toBeInstanceOf(ProviderEgressError);
    expect(base).not.toHaveBeenCalled();
  });

  it("forces redirect:'error' even when the caller asks to follow", async () => {
    const base = vi.fn<(input: unknown, init?: RequestInit) => Promise<Response>>(async () => new Response('{}', { status: 200 }));
    const f = createProviderFetch({ policy, timeoutMs: 1000 }, base as unknown as typeof fetch);
    await f('https://api.openai.com/v1/models', { redirect: 'follow', method: 'GET' });
    const init = base.mock.calls[0][1] ?? {};
    expect(init.redirect).toBe('error');
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('maps a 3xx that reaches it to the redirect error', async () => {
    const base = vi.fn(async () => new Response(null, { status: 302, headers: { location: 'https://evil.example.org/' } }));
    const f = createProviderFetch({ policy, timeoutMs: 1000 }, base as unknown as typeof fetch);
    await expect(f('https://api.openai.com/v1/chat/completions')).rejects.toThrow(REDIRECT_MESSAGE);
  });

  it('finds an egress error through an SDK cause chain', () => {
    const inner = new ProviderEgressError('blocked');
    const wrapped = new Error('Connection error.', { cause: inner });
    expect(findEgressError(wrapped)).toBe(inner);
    expect(findEgressError(new Error('x'))).toBeNull();
  });
});

describe('createProviderFetch against a real redirecting server', () => {
  let server: Server;
  let port = 0;
  let followed = 0;

  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === '/target') {
        followed++;
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end('{"ok":true}');
        return;
      }
      res.writeHead(307, { location: `http://127.0.0.1:${port}/target` });
      res.end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('errors on a redirect instead of following it with credentials', async () => {
    const f = createProviderFetch({ policy: parseHostList(`127.0.0.1:${port}`), timeoutMs: 5000 });
    await expect(
      f(`http://127.0.0.1:${port}/v1/chat/completions`, { method: 'POST', headers: { authorization: 'Bearer sk-test-redirect' }, body: '{}' }),
    ).rejects.toThrow(REDIRECT_MESSAGE);
    expect(followed).toBe(0);
  });
});
