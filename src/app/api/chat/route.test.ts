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
  };
});

vi.mock('@/lib/auth', () => ({ getUserFromRequest: m.getUserFromRequest, AuthError: m.AuthError }));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: vi.fn(async () => ({ allowed: true, resetIn: 0 })) }));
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
    await post();
    const system = m.runAssistantChat.mock.calls.at(-1)?.[0].system as string;
    expect(system).toContain('query_database');
  });

  it('does not mention the SQL tools when they are off', async () => {
    sqlTool.enabled = false;
    await post();
    const system = m.runAssistantChat.mock.calls.at(-1)?.[0].system as string;
    expect(system).not.toMatch(/query_database|list_tables|describe_table/);
    expect(system).toContain('get_detailing_jobs');
    sqlTool.enabled = true;
  });
});

import { POST } from './route';

const post = () =>
  POST(new NextRequest('http://localhost/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'synthetic question' }] }),
  }));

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

  it('keeps the unconfigured 503', async () => {
    m.resolveAiTarget.mockResolvedValue({ kind: 'unconfigured' });
    const res = await post();
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe('Chat service not configured');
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
