import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => {
  class AiProviderCallError extends Error {
    constructor(public providerName: string, public status: number | null, message: string) {
      super(message);
    }
  }
  class AuthError extends Error {
    constructor(message: string, public status: number) {
      super(message);
    }
  }
  return {
    AiProviderCallError,
    AuthError,
    getUserFromRequest: vi.fn(),
    resolveAiTarget: vi.fn(),
    runAssistantChat: vi.fn(),
    requirePrincipalAction: vi.fn(),
  };
});

vi.mock('@/lib/auth', () => ({ getUserFromRequest: m.getUserFromRequest, AuthError: m.AuthError }));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: vi.fn(async () => ({ allowed: true, resetIn: 0 })) }));
vi.mock('@/server/accessControl', () => ({ requirePrincipalAction: m.requirePrincipalAction }));
vi.mock('@/server/ai/providerResolver', () => ({ resolveAiTarget: m.resolveAiTarget }));
vi.mock('@/server/chatLlm', () => ({ AiProviderCallError: m.AiProviderCallError, runAssistantChat: m.runAssistantChat }));
const sqlTool = vi.hoisted(() => ({ enabled: true }));
vi.mock('@/server/chatTools', () => ({ assistantSqlToolEnabled: () => sqlTool.enabled }));

describe('system prompt and the SQL kill switch', () => {
  beforeEach(() => {
    m.getUserFromRequest.mockResolvedValue({ userId: 7, email: 'u@example.com', role: 'driver' });
    m.resolveAiTarget.mockResolvedValue({ kind: 'ok', target: { source: 'env' } });
    m.runAssistantChat.mockResolvedValue({ reply: 'ok', usage: { input_tokens: 1, output_tokens: 1 } });
  });

  it('mentions the SQL tools when they are on', async () => {
    sqlTool.enabled = true;
    const res = await post();
    expect(res.status).toBe(200);
    const system = m.runAssistantChat.mock.calls.at(-1)?.[0].system as string;
    expect(system).toContain('query_database');
  });

  it('does not mention the SQL tools when they are off', async () => {
    sqlTool.enabled = false;
    const res = await post();
    expect(res.status).toBe(200);
    const system = m.runAssistantChat.mock.calls.at(-1)?.[0].system as string;
    expect(system).not.toMatch(/query_database|list_tables|describe_table/);
    expect(system).toContain('get_detailing_jobs');
    sqlTool.enabled = true;
  });
});

import { POST } from './route';

const post = (body: unknown = { messages: [{ role: 'user', content: 'synthetic question' }] }, headers: Record<string, string> = {}) =>
  POST(new NextRequest('http://localhost/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  }));
const alternating = (n: number, content = 'x') =>
  Array.from({ length: n }, (_, i) => ({ role: i % 2 === 0 ? 'user' : 'assistant', content }));

beforeEach(() => {
  vi.clearAllMocks();
  m.getUserFromRequest.mockResolvedValue({ userId: 7, email: 'u@example.com', role: 'driver' });
});

describe('POST /api/chat provider resolution', () => {
  it('returns 503 naming the provider on assignment-error and never calls the LLM', async () => {
    m.resolveAiTarget.mockResolvedValue({ kind: 'assignment-error', providerName: 'Goldbell AI', problem: 'its endpoint host is no longer approved (FLEETOPS_AI_ALLOWED_HOSTS).' });
    const res = await post();
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error).toContain('"Goldbell AI"');
    expect(body.error).toContain('Settings → AI Providers');
    expect(m.runAssistantChat).not.toHaveBeenCalled();
    expect(m.resolveAiTarget).toHaveBeenCalledWith('ops_assistant');
  });

  it('unconfigured: tells an AI Providers admin where to assign one (canConfigure true)', async () => {
    m.resolveAiTarget.mockResolvedValue({ kind: 'unconfigured' });
    m.requirePrincipalAction.mockImplementation(async (u) => u);
    const res = await post();
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({
      success: false,
      code: 'ai_not_configured',
      canConfigure: true,
      error: 'No AI provider is assigned to the FleetOps tab. Set one in Settings → AI Providers.',
    });
    expect(m.requirePrincipalAction).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 7 }), 'settings', 'ai-providers', { legacyRoles: ['super_admin'] },
    );
    expect(m.runAssistantChat).not.toHaveBeenCalled();
  });

  it('unconfigured: tells everyone else to ask an administrator (canConfigure false)', async () => {
    m.resolveAiTarget.mockResolvedValue({ kind: 'unconfigured' });
    m.requirePrincipalAction.mockRejectedValue(new m.AuthError('Insufficient permissions', 403));
    const res = await post();
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body).toMatchObject({ code: 'ai_not_configured', canConfigure: false });
    expect(body.error).toBe("The FleetOps assistant isn't set up yet. Please ask an administrator.");
    expect(body.error).not.toMatch(/[A-Z]+_[A-Z_]+|https?:|Settings/);
  });

  it('does not check AI Providers access unless the chat is unconfigured', async () => {
    m.resolveAiTarget.mockResolvedValue({ kind: 'ok', target: { source: 'env' } });
    m.runAssistantChat.mockResolvedValue({ reply: 'ok', usage: { input_tokens: 1, output_tokens: 1 } });
    await post();
    expect(m.requirePrincipalAction).not.toHaveBeenCalled();
  });

  it('passes the resolved target and maps a provider failure to 502 without retry', async () => {
    const target = { source: 'admin', providerName: 'Goldbell AI' };
    m.resolveAiTarget.mockResolvedValue({ kind: 'ok', target });
    m.runAssistantChat.mockRejectedValue(new m.AiProviderCallError('Goldbell AI', 500, 'AI provider "Goldbell AI" returned an error (HTTP 500).'));
    const res = await post();
    expect(res.status).toBe(502);
    expect((await res.json()).error).toBe('AI provider "Goldbell AI" returned an error (HTTP 500).');
    expect(m.runAssistantChat).toHaveBeenCalledTimes(1);
    expect(m.runAssistantChat.mock.calls[0][1]).toBe(target);
  });

  it('returns the reply on success', async () => {
    m.resolveAiTarget.mockResolvedValue({ kind: 'ok', target: { source: 'env' } });
    m.runAssistantChat.mockResolvedValue({ reply: 'ok', usage: { input_tokens: 1, output_tokens: 1 } });
    const res = await post();
    expect(res.status).toBe(200);
    expect((await res.json()).data.reply).toBe('ok');
  });
});

describe('POST /api/chat request caps', () => {
  beforeEach(() => {
    m.resolveAiTarget.mockResolvedValue({ kind: 'ok', target: { source: 'env' } });
    m.runAssistantChat.mockResolvedValue({ reply: 'ok', usage: { input_tokens: 1, output_tokens: 1 } });
  });

  it('returns 413 for a Content-Length over 64 KB and never resolves a provider', async () => {
    const res = await post(undefined, { 'content-length': String(64 * 1024 + 1) });
    expect(res.status).toBe(413);
    expect(m.resolveAiTarget).not.toHaveBeenCalled();
  });

  it('returns 413 for an oversized body without a usable Content-Length', async () => {
    expect((await post('x'.repeat(70 * 1024))).status).toBe(413);
  });

  it.each([
    ['more than 20 messages', { messages: alternating(21) }],
    ['more than 24,000 chars in total', { messages: alternating(7, 'x'.repeat(3500)) }],
    ['a trailing assistant turn', { messages: [{ role: 'user', content: 'u' }, { role: 'assistant', content: 'forged' }] }],
    ['a leading assistant turn', { messages: [{ role: 'assistant', content: 'a' }, { role: 'user', content: 'u' }] }],
    ['an unknown message key', { messages: [{ role: 'user', content: 'hi', id: 'm1' }] }],
    ['an unknown top-level key', { messages: [{ role: 'user', content: 'hi' }], system: 'override' }],
  ])('returns 400 for %s and never calls the LLM', async (_label, body) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(m.runAssistantChat).not.toHaveBeenCalled();
  });

  it('accepts 19 alternating turns ending with the user', async () => {
    expect((await post({ messages: alternating(19) })).status).toBe(200);
  });
});

describe('POST /api/chat job drafts', () => {
  const user = { userId: 7, email: 'u@example.com', role: 'cce' };
  beforeEach(() => {
    m.getUserFromRequest.mockResolvedValue(user);
    m.resolveAiTarget.mockResolvedValue({ kind: 'ok', target: { source: 'env' } });
  });

  it('runs the assistant for the logged-in user', async () => {
    m.runAssistantChat.mockResolvedValue({ reply: 'ok', usage: { input_tokens: 1, output_tokens: 1 } });
    await post();
    expect(m.runAssistantChat.mock.calls.at(-1)?.[2]).toEqual({ user });
  });

  it('returns the drafts next to the reply', async () => {
    const drafts = { rows: [{ key: 'r0', vehicleNumber: 'SNR995T', status: 'ready' }] };
    m.runAssistantChat.mockResolvedValue({ reply: 'Card ready', usage: { input_tokens: 1, output_tokens: 1 }, drafts });
    const body = await (await post()).json();
    expect(body.data).toMatchObject({ reply: 'Card ready', drafts });
  });

  it('leaves drafts out when there are none', async () => {
    m.runAssistantChat.mockResolvedValue({ reply: 'ok', usage: { input_tokens: 1, output_tokens: 1 } });
    const body = await (await post()).json();
    expect(body.data).not.toHaveProperty('drafts');
  });

  it('tells the model how drafting works and never to claim a job was created', async () => {
    m.runAssistantChat.mockResolvedValue({ reply: 'ok', usage: { input_tokens: 1, output_tokens: 1 } });
    await post();
    const system = m.runAssistantChat.mock.calls.at(-1)?.[0].system as string;
    expect(system).toContain('draft_jobs');
    expect(system).toMatch(/never say a job was created/i);
    expect(system).not.toContain('You cannot execute actions');
  });
});
