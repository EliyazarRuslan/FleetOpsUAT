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
    requireModuleAction: vi.fn(),
    requirePrincipalAction: vi.fn(),
    resolveAiTarget: vi.fn(),
    streamInsightDeltas: vi.fn(),
  };
});

vi.mock('@/lib/auth', () => ({ AuthError: m.AuthError }));
vi.mock('@/server/accessControl', () => ({ requireModuleAction: m.requireModuleAction, requirePrincipalAction: m.requirePrincipalAction }));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: vi.fn(async () => ({ allowed: true, resetIn: 0 })) }));
vi.mock('@/lib/maxdb', () => ({ getMaxPool: vi.fn(async () => ({})) }));
vi.mock('@/lib/fleet-stats', () => ({
  fetchGbcrFleetSummary: vi.fn(async () => ({ total: 1, hiredOut: 1, notReady: 0, idle: 0, booked: 0, utilizationRate: 100 })),
}));
vi.mock('@/lib/db', () => ({ getReadPool: vi.fn() }));
vi.mock('@/server/ai/providerResolver', () => ({ resolveAiTarget: m.resolveAiTarget }));
vi.mock('@/server/chatLlm', () => ({ AiProviderCallError: m.AiProviderCallError, streamInsightDeltas: m.streamInsightDeltas }));

import { POST } from './route';

const post = () =>
  POST(new NextRequest('http://localhost/api/ai/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'synthetic question' }] }),
  }));

beforeEach(() => {
  vi.clearAllMocks();
  m.requireModuleAction.mockResolvedValue({ userId: 3, email: 'm@example.com', role: 'branch_manager' });
});

describe('POST /api/ai/chat', () => {
  it('returns 503 before streaming when the assignment cannot be used', async () => {
    m.resolveAiTarget.mockResolvedValue({ kind: 'assignment-error', providerName: 'Synthetic', problem: 'the saved key cannot be decrypted.' });
    const res = await post();
    expect(res.status).toBe(503);
    expect((await res.json()).error).toContain('"Synthetic"');
    expect(m.streamInsightDeltas).not.toHaveBeenCalled();
    expect(m.resolveAiTarget).toHaveBeenCalledWith('insights_chat');
  });

  it('unconfigured: admins get the settings pointer and canConfigure true', async () => {
    m.resolveAiTarget.mockResolvedValue({ kind: 'unconfigured' });
    m.requirePrincipalAction.mockImplementation(async (u) => u);
    const res = await post();
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({
      success: false,
      code: 'ai_not_configured',
      canConfigure: true,
      error: 'No AI provider is assigned to AI Insights chat. Set one in Settings → AI Providers.',
    });
    expect(m.requirePrincipalAction).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 3 }), 'settings', 'ai-providers', { legacyRoles: ['super_admin'] },
    );
    expect(m.streamInsightDeltas).not.toHaveBeenCalled();
  });

  it('unconfigured: non-admins are told to ask an administrator (canConfigure false)', async () => {
    m.resolveAiTarget.mockResolvedValue({ kind: 'unconfigured' });
    m.requirePrincipalAction.mockRejectedValue(new m.AuthError('Insufficient permissions', 403));
    const res = await post();
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body).toMatchObject({ code: 'ai_not_configured', canConfigure: false });
    expect(body.error).toBe("AI Insights chat isn't set up yet. Please ask an administrator.");
    expect(body.error).not.toMatch(/[A-Z]+_[A-Z_]+|https?:|Settings/);
  });

  it('emits an error event before [DONE] when the provider fails mid-stream', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    m.resolveAiTarget.mockResolvedValue({ kind: 'ok', target: { providerName: 'Synthetic' } });
    m.streamInsightDeltas.mockImplementation(async function* () {
      yield 'partial';
      throw new m.AiProviderCallError('Synthetic', 500, 'AI provider "Synthetic" returned an error (HTTP 500).');
    });
    const res = await post();
    expect(res.status).toBe(200);
    const text = await res.text();
    const events = text.split('\n\n').filter(Boolean);
    expect(events).toEqual([
      'data: {"content":"partial"}',
      'data: {"error":"AI provider \\"Synthetic\\" returned an error (HTTP 500)."}',
      'data: [DONE]',
    ]);
  });

  it('streams content normally', async () => {
    m.resolveAiTarget.mockResolvedValue({ kind: 'ok', target: { providerName: 'Synthetic' } });
    m.streamInsightDeltas.mockImplementation(async function* () {
      yield 'Hello';
    });
    const text = await (await post()).text();
    expect(text).toBe('data: {"content":"Hello"}\n\ndata: [DONE]\n\n');
  });
});
