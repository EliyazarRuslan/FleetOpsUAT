import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => {
  class AuthError extends Error {
    constructor(message: string, public status: number) {
      super(message);
    }
  }
  return {
    AuthError,
    getUserFromRequest: vi.fn(),
    runAssistantChat: vi.fn(),
    sqlToolEnabled: { value: true },
  };
});

vi.mock('@/lib/auth', () => ({ getUserFromRequest: m.getUserFromRequest, AuthError: m.AuthError }));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: vi.fn(async () => ({ allowed: true, resetIn: 0 })) }));
vi.mock('@/server/chatLlm', () => ({
  configuredChatProvider: () => 'anthropic',
  runAssistantChat: m.runAssistantChat,
}));
vi.mock('@/server/chatTools', () => ({ assistantSqlToolEnabled: () => m.sqlToolEnabled.value }));

import { POST } from './route';

const post = () =>
  POST(new NextRequest('http://localhost/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'synthetic question' }] }),
  }));

function lastSystemPrompt(): string {
  return m.runAssistantChat.mock.calls.at(-1)?.[0].system as string;
}

describe('POST /api/chat system prompt and the SQL kill switch', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.getUserFromRequest.mockResolvedValue({ userId: 7, email: 'u@example.com', role: 'driver' });
    m.runAssistantChat.mockResolvedValue({ reply: 'ok', usage: { input_tokens: 1, output_tokens: 1 } });
    m.sqlToolEnabled.value = true;
  });

  it('describes the SQL tools when they are on', async () => {
    const res = await post();
    expect(res.status).toBe(200);
    expect(lastSystemPrompt()).toContain('query_database');
  });

  it('does not describe the SQL tools when they are off', async () => {
    m.sqlToolEnabled.value = false;
    const res = await post();
    expect(res.status).toBe(200);
    const system = lastSystemPrompt();
    expect(system).not.toMatch(/query_database|list_tables|describe_table/);
    expect(system).toContain('get_detailing_jobs');
  });
});
