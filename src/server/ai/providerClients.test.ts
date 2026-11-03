import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { anthropicClient, openaiClient } from './providerClients';
import type { AiTarget } from './types';

const KEY = 'sk-synthetic-clients-key-0000000000aa';

function target(over: Partial<AiTarget>): AiTarget {
  return {
    source: 'admin', providerId: 'p', providerName: 'Synthetic', type: 'openai', endpoint: 'https://api.openai.com/v1',
    model: 'm', displayAlias: null, apiKey: KEY, supportsTools: true, supportsStreaming: true,
    tokenParam: 'max_tokens', toolReasoningEffort: null, ...over,
  };
}

function capture() {
  const headers: Headers[] = [];
  const fn = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
    headers.push(new Headers(init?.headers));
    return new Response(JSON.stringify({}), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  return { fn: fn as unknown as typeof fetch, headers };
}

beforeEach(() => {
  vi.stubEnv('FLEETOPS_AI_ALLOWED_HOSTS', '');
  // Ambient credentials an operator might have set for other tools.
  vi.stubEnv('ANTHROPIC_AUTH_TOKEN', 'ambient-anthropic-bearer');
  vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-ambient');
  vi.stubEnv('OPENAI_ORG_ID', 'org-ambient');
  vi.stubEnv('OPENAI_PROJECT_ID', 'proj_ambient');
  vi.stubEnv('OPENAI_API_KEY', 'sk-openai-ambient');
  vi.stubEnv('OPENAI_LOG', 'debug');
  vi.stubEnv('ANTHROPIC_LOG', 'debug');
});
afterEach(() => vi.unstubAllEnvs());

describe('provider clients ignore ambient env credentials', () => {
  it('Anthropic sends only the target key, never ANTHROPIC_AUTH_TOKEN', async () => {
    const c = capture();
    const client = anthropicClient(target({ type: 'anthropic', endpoint: 'https://api.anthropic.com' }), { fetch: c.fn, maxRetries: 0 });
    await client.messages.create({ model: 'm', max_tokens: 1, messages: [{ role: 'user', content: 'Reply with OK.' }] }).catch(() => undefined);
    expect(c.headers).toHaveLength(1);
    const h = c.headers[0];
    expect(h.get('x-api-key')).toBe(KEY);
    expect(h.get('authorization')).toBeNull();
    expect(JSON.stringify([...h.entries()])).not.toContain('ambient');
  });

  it('OpenAI sends no organization/project headers from OPENAI_ORG_ID / OPENAI_PROJECT_ID', async () => {
    const c = capture();
    const client = openaiClient(target({}), { fetch: c.fn, maxRetries: 0 });
    await client.chat.completions.create({ model: 'm', messages: [{ role: 'user', content: 'Reply with OK.' }] }).catch(() => undefined);
    expect(c.headers).toHaveLength(1);
    const h = c.headers[0];
    expect(h.get('authorization')).toBe(`Bearer ${KEY}`);
    expect(h.get('openai-organization')).toBeNull();
    expect(h.get('openai-project')).toBeNull();
    expect(JSON.stringify([...h.entries()])).not.toContain('ambient');
  });

  it('pins the SDK log level to warn regardless of OPENAI_LOG / ANTHROPIC_LOG', () => {
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    const o = openaiClient(target({}), { fetch: capture().fn });
    const a = anthropicClient(target({ type: 'anthropic', endpoint: 'https://api.anthropic.com' }), { fetch: capture().fn });
    expect((o as unknown as { logLevel?: string }).logLevel).toBe('warn');
    expect((a as unknown as { logLevel?: string }).logLevel).toBe('warn');
    debug.mockRestore();
  });
});
