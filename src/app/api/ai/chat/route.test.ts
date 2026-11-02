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
    resolveAiTarget: vi.fn(),
    streamInsightDeltas: vi.fn(),
  };
});

vi.mock('@/lib/auth', () => ({ AuthError: m.AuthError }));
vi.mock('@/server/accessControl', () => ({ requireModuleAction: m.requireModuleAction }));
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
