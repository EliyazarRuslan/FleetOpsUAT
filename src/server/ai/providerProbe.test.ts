import { describe, expect, it } from 'vitest';
import { parseHostList } from './hostPolicy';
import { MAX_PROBE_CALLS, PROBE_PROMPTS, PROBE_TOOL, probeProvider, type ProbeInput } from './providerProbe';

/* Synthetic only — no real provider is contacted. */
const KEY = 'sk-synthetic-probe-key-1234567890abcd';
const policy = parseHostList('api.openai.com,api.anthropic.com,llm.example.com');

type Body = Record<string, unknown>;
type Reply = { status?: number; json?: unknown; sse?: string };

function fakeFetch(handler: (url: string, body: Body) => Reply) {
  const calls: { url: string; body: Body; headers: Headers }[] = [];
  const fn = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const body = JSON.parse(String(init?.body ?? '{}')) as Body;
    calls.push({ url, body, headers: new Headers(init?.headers) });
    const r = handler(url, body);
    if (r.sse !== undefined) {
      return new Response(r.sse, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    }
    return new Response(JSON.stringify(r.json ?? {}), { status: r.status ?? 200, headers: { 'content-type': 'application/json' } });
  };
  return { fn: fn as typeof fetch, calls };
}

const completion = (toolCall: boolean) => ({
  id: 'c', object: 'chat.completion', created: 0, model: 'm',
  choices: [{
    index: 0, finish_reason: toolCall ? 'tool_calls' : 'stop',
    message: toolCall
      ? { role: 'assistant', content: null, tool_calls: [{ id: 't1', type: 'function', function: { name: PROBE_TOOL, arguments: '{}' } }] }
      : { role: 'assistant', content: 'OK' },
  }],
});
const openAiSse = 'data: {"id":"c","object":"chat.completion.chunk","created":0,"model":"m","choices":[{"index":0,"delta":{"role":"assistant","content":"OK"},"finish_reason":null}]}\n\ndata: [DONE]\n\n';
const oaError = (status: number, message: string, param: string | null = null) => ({
  status, json: { error: { message, type: 'invalid_request_error', param, code: null } },
});

const openai: ProbeInput = { type: 'openai', endpoint: 'https://api.openai.com/v1', apiKey: KEY, model: 'gpt-test' };
const compatible: ProbeInput = { type: 'openai_compatible', endpoint: 'https://llm.example.com/api', apiKey: KEY, model: 'local-test' };

function assertSyntheticOnly(calls: { body: Body }[]) {
  for (const { body } of calls) {
    const messages = body.messages as { role: string; content: string }[];
    expect(body.system).toBeUndefined();
    for (const m of messages) {
      expect(m.role).toBe('user');
      expect([PROBE_PROMPTS.tool, PROBE_PROMPTS.plain]).toContain(m.content);
    }
    const tools = (body.tools as Record<string, unknown>[] | undefined) ?? [];
    for (const t of tools) {
      const name = (t.function as { name?: string } | undefined)?.name ?? (t.name as string);
      expect(name).toBe(PROBE_TOOL);
    }
  }
}

describe('probeProvider — OpenAI style', () => {
  it('detects tool support with a forced tool call and uses max_completion_tokens for OpenAI', async () => {
    const f = fakeFetch((_u, b) => (b.stream ? { sse: openAiSse } : { json: completion(true) }));
    const r = await probeProvider(openai, { fetch: f.fn, policy });
    expect(r).toMatchObject({ ok: true, supportsTools: true, supportsStreaming: true, tokenParam: 'max_completion_tokens', toolReasoningEffort: null });
    expect(f.calls[0].url).toBe('https://api.openai.com/v1/chat/completions');
    expect(f.calls[0].body.max_completion_tokens).toBeDefined();
    expect(f.calls[0].body.tool_choice).toEqual({ type: 'function', function: { name: PROBE_TOOL } });
    expect(f.calls).toHaveLength(2);
    assertSyntheticOnly(f.calls);
  });

  it("retries once with reasoning_effort 'none' and records it", async () => {
    const f = fakeFetch((_u, b) => {
      if (b.stream) return { sse: openAiSse };
      if (b.reasoning_effort !== 'none') return oaError(400, "Function tools with reasoning_effort are not supported; set reasoning_effort to 'none'", 'reasoning_effort');
      return { json: completion(true) };
    });
    const r = await probeProvider(openai, { fetch: f.fn, policy });
    expect(r).toMatchObject({ ok: true, supportsTools: true, toolReasoningEffort: 'none' });
    expect(f.calls[1].body.reasoning_effort).toBe('none');
  });

  it('fails a 401 after one call with a redacted message', async () => {
    const f = fakeFetch(() => oaError(401, `Incorrect API key provided: ${KEY}. You can find your API key at platform.`));
    const r = await probeProvider(openai, { fetch: f.fn, policy });
    expect(r.ok).toBe(false);
    expect(f.calls).toHaveLength(1);
    expect(r.message).toMatch(/^HTTP 401/);
    expect(r.message).not.toContain(KEY);
    expect(r.message).not.toContain(KEY.slice(0, 12));
    expect(r.message.length).toBeLessThanOrEqual(300);
  });

  it('switches a compatible server from max_tokens to max_completion_tokens', async () => {
    const f = fakeFetch((_u, b) => {
      if ('max_tokens' in b) return oaError(400, "Unsupported parameter: 'max_tokens'. Use 'max_completion_tokens' instead.", 'max_tokens');
      return b.stream ? { sse: openAiSse } : { json: completion(true) };
    });
    const r = await probeProvider(compatible, { fetch: f.fn, policy });
    expect(r).toMatchObject({ ok: true, tokenParam: 'max_completion_tokens', supportsTools: true });
    expect(f.calls[0].url).toBe('https://llm.example.com/api/chat/completions');
  });

  it('switches OpenAI from max_completion_tokens to max_tokens when rejected', async () => {
    const f = fakeFetch((_u, b) => {
      if ('max_completion_tokens' in b) return oaError(400, 'Unrecognized request argument supplied: max_completion_tokens', null);
      return b.stream ? { sse: openAiSse } : { json: completion(true) };
    });
    const r = await probeProvider(openai, { fetch: f.fn, policy });
    expect(r).toMatchObject({ ok: true, tokenParam: 'max_tokens' });
  });

  it('reports ok without tools when tools are rejected but plain chat works', async () => {
    const f = fakeFetch((_u, b) => {
      if (b.tools) return oaError(400, 'tools are not supported by this model', 'tools');
      return b.stream ? { sse: openAiSse } : { json: completion(false) };
    });
    const r = await probeProvider(compatible, { fetch: f.fn, policy });
    expect(r).toMatchObject({ ok: true, supportsTools: false, supportsStreaming: true });
    expect(f.calls).toHaveLength(3);
  });

  it('reports no tool support when the model answers without calling the tool', async () => {
    const f = fakeFetch((_u, b) => (b.stream ? { sse: openAiSse } : { json: completion(false) }));
    const r = await probeProvider(compatible, { fetch: f.fn, policy });
    expect(r).toMatchObject({ ok: true, supportsTools: false });
  });

  it('detects missing streaming support', async () => {
    const f = fakeFetch((_u, b) => (b.stream ? oaError(400, 'stream not supported', 'stream') : { json: completion(true) }));
    const r = await probeProvider(compatible, { fetch: f.fn, policy });
    expect(r).toMatchObject({ ok: true, supportsTools: true, supportsStreaming: false });
  });

  it('never exceeds the call budget and sends only synthetic prompts', async () => {
    const f = fakeFetch((_u, b) => {
      if ('max_tokens' in b) return oaError(400, 'max_tokens unsupported', 'max_tokens');
      if (b.tools && b.reasoning_effort !== 'none') return oaError(400, 'reasoning', 'reasoning_effort');
      if (b.tools) return oaError(400, 'no tools', 'tools');
      return b.stream ? { sse: openAiSse } : { json: completion(false) };
    });
    const r = await probeProvider(compatible, { fetch: f.fn, policy });
    expect(f.calls.length).toBeLessThanOrEqual(MAX_PROBE_CALLS);
    expect(r.ok).toBe(true);
    assertSyntheticOnly(f.calls);
  });

  it('refuses a host outside the allowlist without any request', async () => {
    const f = fakeFetch(() => ({ json: completion(true) }));
    const r = await probeProvider({ ...compatible, endpoint: 'https://evil.example.org/v1' }, { fetch: f.fn, policy });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/not an approved AI host/);
    expect(f.calls).toHaveLength(0);
  });

  it('maps a redirect to the redirect message', async () => {
    const fn = (async () => new Response(null, { status: 302, headers: { location: 'https://evil.example.org' } })) as unknown as typeof fetch;
    const r = await probeProvider(openai, { fetch: fn, policy });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/redirect/);
  });
});

describe('probeProvider — Anthropic', () => {
  const anthropic: ProbeInput = { type: 'anthropic', endpoint: 'https://api.anthropic.com', apiKey: KEY, model: 'claude-test' };
  const message = (toolUse: boolean) => ({
    id: 'msg', type: 'message', role: 'assistant', model: 'claude-test',
    content: toolUse ? [{ type: 'tool_use', id: 't1', name: PROBE_TOOL, input: {} }] : [{ type: 'text', text: 'OK' }],
    stop_reason: toolUse ? 'tool_use' : 'end_turn', stop_sequence: null,
    usage: { input_tokens: 1, output_tokens: 1 },
  });
  const sse = `event: message_start\ndata: ${JSON.stringify({ type: 'message_start', message: { ...message(false), content: [] } })}\n\n`;

  it('detects a forced tool_use and streaming', async () => {
    const f = fakeFetch((_u, b) => (b.stream ? { sse } : { json: message(true) }));
    const r = await probeProvider(anthropic, { fetch: f.fn, policy });
    expect(r).toMatchObject({ ok: true, supportsTools: true, supportsStreaming: true, tokenParam: 'max_tokens' });
    expect(f.calls[0].url).toBe('https://api.anthropic.com/v1/messages');
    expect(f.calls[0].body.tool_choice).toEqual({ type: 'tool', name: PROBE_TOOL });
    expect(f.calls[0].headers.get('x-api-key')).toBe(KEY);
    assertSyntheticOnly(f.calls);
  });

  it('fails fast on 401 without leaking the key', async () => {
    const f = fakeFetch(() => ({ status: 401, json: { type: 'error', error: { type: 'authentication_error', message: `invalid x-api-key ${KEY}` } } }));
    const r = await probeProvider(anthropic, { fetch: f.fn, policy });
    expect(r.ok).toBe(false);
    expect(f.calls).toHaveLength(1);
    expect(r.message).not.toContain(KEY);
  });
});
