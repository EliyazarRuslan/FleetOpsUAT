import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const tools = vi.hoisted(() => {
  const fast = { name: 'get_fleet_summary', description: 'synthetic', input_schema: { type: 'object' as const, properties: {} } };
  const sql = { name: 'query_database', description: 'synthetic', input_schema: { type: 'object' as const, properties: {} } };
  return { fast, sql, available: { fn: (): unknown[] => [fast, sql] } };
});

vi.mock('@/server/chatTools', () => ({
  CHAT_TOOLS: [tools.fast, tools.sql],
  availableChatTools: () => tools.available.fn(),
  runChatTool: vi.fn(async () => '{}'),
}));

import { runChatTool } from '@/server/chatTools';
import { AiProviderCallError, configuredChatProvider, runAssistantChat, runGeneralChat, streamInsightDeltas } from './chatLlm';
import type { AiTarget } from './ai/types';

const KEY = 'sk-synthetic-runtime-key-00000000abcd';

function target(over: Partial<AiTarget> = {}): AiTarget {
  return {
    source: 'admin', providerId: 'p1', providerName: 'Synthetic GPT', type: 'openai',
    endpoint: 'https://api.openai.com/v1', model: 'gpt-test', displayAlias: null, apiKey: KEY,
    supportsTools: true, supportsStreaming: true, tokenParam: 'max_tokens', toolReasoningEffort: null,
    ...over,
  };
}

type Captured = { url: string; body: Record<string, unknown> };
let captured: Captured[] = [];

function stubFetch(reply: (body: Record<string, unknown>) => Response) {
  captured = [];
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
    captured.push({ url, body });
    return reply(body);
  }));
}

const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
const completion = { id: 'c', object: 'chat.completion', created: 0, model: 'm', choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: 'Synthetic answer' } }], usage: { prompt_tokens: 3, completion_tokens: 2 } };

beforeEach(() => {
  vi.stubEnv('FLEETOPS_AI_ALLOWED_HOSTS', '');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('configuredChatProvider (deprecated env view)', () => {
  it('prefers Anthropic when that key is set', () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-test');
    vi.stubEnv('OPENAI_API_KEY', 'sk-openai-test');
    expect(configuredChatProvider()).toBe('anthropic');
  });

  it('falls back to OpenAI when Anthropic is missing', () => {
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    vi.stubEnv('OPENAI_API_KEY', 'sk-openai-test');
    expect(configuredChatProvider()).toBe('openai');
  });

  it('returns null when neither key is set', () => {
    vi.stubEnv('ANTHROPIC_API_KEY', '  ');
    vi.stubEnv('OPENAI_API_KEY', '');
    expect(configuredChatProvider()).toBeNull();
  });
});

describe('runAssistantChat request shape', () => {
  it('uses the probed token field and the target model', async () => {
    stubFetch(() => json(completion));
    const r = await runAssistantChat({ system: 'synthetic system', messages: [{ role: 'user', content: 'hi' }] }, target({ tokenParam: 'max_completion_tokens' }));
    expect(r.reply).toBe('Synthetic answer');
    expect(captured[0].url).toBe('https://api.openai.com/v1/chat/completions');
    expect(captured[0].body).toMatchObject({ model: 'gpt-test', max_completion_tokens: 4096 });
    expect(captured[0].body.max_tokens).toBeUndefined();
    expect(captured[0].body.reasoning_effort).toBeUndefined();
  });

  it("adds reasoning_effort 'none' on tool calls when the provider needs it", async () => {
    stubFetch(() => json(completion));
    await runAssistantChat({ system: 's', messages: [{ role: 'user', content: 'hi' }] }, target({ toolReasoningEffort: 'none' }));
    expect(captured[0].body).toMatchObject({ reasoning_effort: 'none', max_tokens: 4096 });
  });

  it('wraps provider errors without body text or key, and does not retry elsewhere', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    stubFetch(() => json({ error: { message: `Incorrect API key provided: ${KEY}`, type: 'invalid_request_error', param: null, code: null } }, 401));
    const err = await runAssistantChat({ system: 's', messages: [{ role: 'user', content: 'hi' }] }, target()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiProviderCallError);
    expect((err as Error).message).toBe('AI provider "Synthetic GPT" returned an error (HTTP 401).');
    expect(captured.every((c) => c.url.startsWith('https://api.openai.com/'))).toBe(true);
    expect(JSON.stringify(errSpy.mock.calls)).not.toContain(KEY);
  });

  it('refuses to send credentials to a host outside the allowlist', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    stubFetch(() => json(completion));
    const err = await runAssistantChat(
      { system: 's', messages: [{ role: 'user', content: 'hi' }] },
      target({ type: 'openai_compatible', endpoint: 'https://evil.example.org/v1' }),
    ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiProviderCallError);
    expect((err as Error).message).toBe('AI provider "Synthetic GPT" cannot be used: the configured AI provider\'s endpoint is not approved.');
    expect((err as Error).message).not.toMatch(/evil\.example\.org|FLEETOPS/);
    expect(captured).toHaveLength(0);
  });
});

describe('tool list honours the SQL kill switch', () => {
  afterEach(() => {
    tools.available.fn = () => [tools.fast, tools.sql];
  });

  it('OpenAI-style requests offer only availableChatTools()', async () => {
    tools.available.fn = () => [tools.fast];
    stubFetch(() => json(completion));
    await runAssistantChat({ system: 's', messages: [{ role: 'user', content: 'hi' }] }, target());
    const names = (captured[0].body.tools as { function: { name: string } }[]).map((t) => t.function.name);
    expect(names).toEqual(['get_fleet_summary']);
  });

  it('Anthropic requests offer only availableChatTools()', async () => {
    tools.available.fn = () => [tools.fast];
    stubFetch(() => json({ id: 'm', type: 'message', role: 'assistant', model: 'x', content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }));
    await runAssistantChat({ system: 's', messages: [{ role: 'user', content: 'hi' }] }, target({ type: 'anthropic', endpoint: 'https://api.anthropic.com' }));
    const names = (captured[0].body.tools as { name: string }[]).map((t) => t.name);
    expect(names).toEqual(['get_fleet_summary']);
  });

  it('offers the SQL tools when the switch is on', async () => {
    stubFetch(() => json({ id: 'm', type: 'message', role: 'assistant', model: 'x', content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }));
    await runAssistantChat({ system: 's', messages: [{ role: 'user', content: 'hi' }] }, target({ type: 'anthropic', endpoint: 'https://api.anthropic.com' }));
    const names = (captured[0].body.tools as { name: string }[]).map((t) => t.name);
    expect(names).toEqual(['get_fleet_summary', 'query_database']);
  });
});

describe('redirect refusal', () => {
  it('gets its own generic message, not "not approved"', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    stubFetch(() => new Response(null, { status: 302, headers: { location: 'https://evil.example.org/' } }));
    const err = await runAssistantChat({ system: 's', messages: [{ role: 'user', content: 'hi' }] }, target()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiProviderCallError);
    expect((err as Error).message).toBe(
      'AI provider "Synthetic GPT" cannot be used: the configured AI provider redirected the request, which is not allowed.',
    );
    expect((err as Error).message).not.toMatch(/evil|FLEETOPS|approved/);
  });
});

describe('streamInsightDeltas', () => {
  it('makes one non-stream call and yields the text once when streaming is unsupported', async () => {
    stubFetch(() => json(completion));
    const out: string[] = [];
    for await (const t of streamInsightDeltas({ system: 's', turns: [{ role: 'user', content: 'hi' }] }, target({ supportsStreaming: false }))) out.push(t);
    expect(out).toEqual(['Synthetic answer']);
    expect(captured[0].body.stream).toBeUndefined();
    expect(captured[0].body.max_tokens).toBe(1000);
  });
});

describe('runGeneralChat (assistant General tab)', () => {
  const anthropicReply = { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [{ type: 'text', text: 'General answer' }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 4, output_tokens: 3 } };
  const args = { system: 'synthetic system', messages: [{ role: 'user' as const, content: 'hi' }] };

  it('sends one OpenAI-style call with no tools, the system prompt first', async () => {
    stubFetch(() => json(completion));
    const r = await runGeneralChat(args, target({ supportsTools: false, tokenParam: 'max_completion_tokens' }));
    expect(captured).toHaveLength(1);
    expect(captured[0].body).not.toHaveProperty('tools');
    expect(captured[0].body).not.toHaveProperty('tool_choice');
    expect(captured[0].body.messages).toEqual([{ role: 'system', content: 'synthetic system' }, { role: 'user', content: 'hi' }]);
    expect(captured[0].body).toHaveProperty('max_completion_tokens');
    expect(r).toEqual({ reply: 'Synthetic answer', usage: { input_tokens: 3, output_tokens: 2 } });
  });

  it('sends one Anthropic call with no tools', async () => {
    stubFetch(() => json(anthropicReply));
    const r = await runGeneralChat(args, target({ type: 'anthropic', endpoint: 'https://api.anthropic.com' }));
    expect(captured).toHaveLength(1);
    expect(captured[0].body).not.toHaveProperty('tools');
    expect(captured[0].body.system).toBe('synthetic system');
    expect(r.reply).toBe('General answer');
  });

  it('wraps a provider failure without retrying', async () => {
    stubFetch(() => json({ error: { message: 'boom' } }, 400));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const err = await runGeneralChat(args, target()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiProviderCallError);
    expect((err as Error).message).toBe('AI provider "Synthetic GPT" returned an error (HTTP 400).');
    expect(captured).toHaveLength(1);
  });
});

describe('draft_jobs results come back as drafts', () => {
  const user = { userId: 7, email: 'cce@example.com', role: 'cce', branchId: null } as import('@/types/auth').AuthUser;
  const rows = { rows: [{ key: 'r0', vehicleNumber: 'SNR995T', status: 'ready' }] };
  const run = vi.mocked(runChatTool);

  beforeEach(() => {
    run.mockReset();
    run.mockImplementation(async (name, _input, ctx) => {
      if (name === 'draft_jobs') ctx?.onDrafts?.(rows as never);
      return JSON.stringify(rows);
    });
  });

  it('OpenAI-style: returns the last draft_jobs result and passes the user to the tool', async () => {
    const call = { ...completion, choices: [{ index: 0, finish_reason: 'tool_calls', message: { role: 'assistant', content: null, tool_calls: [{ id: 't1', type: 'function', function: { name: 'draft_jobs', arguments: '{"rows":[{"plate":"SNR995T"}]}' } }] } }] };
    let n = 0;
    stubFetch(() => json(n++ === 0 ? call : completion));
    const out = await runAssistantChat({ system: 's', messages: [{ role: 'user', content: 'create job SNR995T' }] }, target(), { user });
    expect(out.drafts).toEqual(rows);
    expect(run.mock.calls[0][2]?.user).toBe(user);
  });

  it('Anthropic: returns the last draft_jobs result', async () => {
    const toolUse = { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [{ type: 'tool_use', id: 'tu1', name: 'draft_jobs', input: { rows: [{ plate: 'SNR995T' }] } }], stop_reason: 'tool_use', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } };
    const done = { ...toolUse, content: [{ type: 'text', text: 'Card ready' }], stop_reason: 'end_turn' };
    let n = 0;
    stubFetch(() => json(n++ === 0 ? toolUse : done));
    const out = await runAssistantChat({ system: 's', messages: [{ role: 'user', content: 'create job SNR995T' }] }, target({ type: 'anthropic', endpoint: 'https://api.anthropic.com' }), { user });
    expect(out.drafts).toEqual(rows);
    expect(out.reply).toBe('Card ready');
  });

  it('a reply with no draft_jobs call carries no drafts', async () => {
    stubFetch(() => json(completion));
    const out = await runAssistantChat({ system: 's', messages: [{ role: 'user', content: 'Created SNR995T for you' }] }, target(), { user });
    expect(out.drafts).toBeUndefined();
  });
});

describe('tool-loop token budget fits a 20-row draft_jobs call', () => {
  it('Anthropic tool requests allow 4096 output tokens', async () => {
    stubFetch(() => json({ id: 'm', type: 'message', role: 'assistant', model: 'x', content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }));
    await runAssistantChat({ system: 's', messages: [{ role: 'user', content: 'hi' }] }, target({ type: 'anthropic', endpoint: 'https://api.anthropic.com' }));
    expect(captured[0].body.max_tokens).toBe(4096);
  });
});
