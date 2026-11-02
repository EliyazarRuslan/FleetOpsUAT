import { randomBytes } from 'node:crypto';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/*
 * Route-level tests for the AI provider admin API. The real service, views,
 * crypto and resolver run; only the DB repository, the live probe, audit,
 * the gate and the rate limiter are mocked. No provider is contacted.
 */
const m = vi.hoisted(() => {
  class AuthError extends Error {
    constructor(message: string, public status: number) {
      super(message);
    }
  }
  return {
    AuthError,
    gate: vi.fn(),
    checkRateLimit: vi.fn(),
    probeProvider: vi.fn(),
    logActionAudit: vi.fn(),
    repo: {
      listProviders: vi.fn(),
      getProvider: vi.fn(),
      providerNameTaken: vi.fn(),
      listAssignments: vi.fn(),
      insertProvider: vi.fn(),
      updateProvider: vi.fn(),
      recordTest: vi.fn(),
      deleteProviderIfUnassigned: vi.fn(),
      setAssignment: vi.fn(),
      loadAssignedRows: vi.fn(),
      readConfigVersion: vi.fn(),
    },
  };
});

vi.mock('@/lib/auth', () => ({ AuthError: m.AuthError }));
vi.mock('@/server/accessControl', () => ({ requireModuleAction: m.gate }));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: m.checkRateLimit }));
vi.mock('@/server/audit', () => ({ logActionAudit: m.logActionAudit }));
vi.mock('@/server/ai/providerProbe', () => ({ probeProvider: m.probeProvider }));
vi.mock('@/server/ai/providerRepo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/server/ai/providerRepo')>()),
  ...m.repo,
}));

import { GET, POST } from './route';
import { DELETE, PUT } from './[id]/route';
import { POST as TEST } from './[id]/test/route';
import { PUT as ASSIGN } from '../ai-provider-assignments/[usage]/route';
import { AiTablesMissingError, type ProviderRow } from '@/server/ai/providerRepo';
import { keyHint, providerKeyAad, sealSecret } from '@/server/ai/secretBox';

const MASTER = randomBytes(32).toString('base64');
const ID = '4a3b2c1d-0e9f-4a8b-9c7d-6e5f4a3b2c1d';
const KEY = 'sk-synthetic-route-key-00000000000077aa';
const PROBE = { ok: true, supportsTools: true, supportsStreaming: true, tokenParam: 'max_tokens', toolReasoningEffort: null, latencyMs: 50, message: 'Connected in 50 ms.' };

let row: ProviderRow;

function req(method: string, path: string, body?: unknown): NextRequest {
  return new NextRequest(`http://localhost${path}`, {
    method,
    ...(body !== undefined ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
}
const ctx = <T extends Record<string, string>>(p: T) => ({ params: Promise.resolve(p) });

async function expectNoSecrets(res: Response) {
  const text = await res.clone().text();
  expect(text).not.toContain(KEY);
  expect(text).not.toContain('v1:');
  expect(text).not.toContain(row.key_ciphertext);
  expect(text).not.toMatch(/ciphertext|key_kid|keyKid/i);
  return JSON.parse(text) as { success: boolean; data?: unknown; error?: string };
}

const validBody = { name: 'Synthetic GPT', type: 'openai', endpoint: '', apiKey: KEY, modelId: 'gpt-test' };

beforeEach(() => {
  vi.stubEnv('FLEETOPS_AI_SECRETS_KEY', MASTER);
  vi.stubEnv('FLEETOPS_AI_ALLOWED_HOSTS', '');
  vi.stubEnv('ANTHROPIC_API_KEY', '');
  vi.stubEnv('OPENAI_API_KEY', '');
  for (const fn of Object.values(m.repo)) fn.mockReset();
  const sealed = sealSecret(KEY, providerKeyAad(ID, 'https://api.openai.com/v1'));
  row = {
    id: ID, name: 'Synthetic GPT', provider_type: 'openai', endpoint: 'https://api.openai.com/v1', model_id: 'gpt-test',
    display_alias: null, key_ciphertext: sealed.sealed, key_hint: keyHint(KEY), key_kid: sealed.kid,
    supports_tools: true, supports_streaming: true, token_param: 'max_tokens', tool_reasoning_effort: null,
    last_tested_at: new Date(), last_test_ok: true, last_test_message: 'ok', last_test_latency_ms: 50,
    updated_at: new Date(), updated_by: 'admin@example.com', row_ver: Buffer.alloc(8, 1),
  };
  m.gate.mockReset().mockResolvedValue({ userId: 1, email: 'admin@example.com', role: 'super_admin' });
  m.checkRateLimit.mockReset().mockResolvedValue({ allowed: true, resetIn: 0 });
  m.probeProvider.mockReset().mockResolvedValue(PROBE);
  m.logActionAudit.mockReset().mockResolvedValue(undefined);
  m.repo.listProviders.mockResolvedValue([row]);
  m.repo.getProvider.mockResolvedValue(row);
  m.repo.providerNameTaken.mockResolvedValue(false);
  m.repo.listAssignments.mockResolvedValue(new Map([['ops_assistant', ID]]));
  m.repo.loadAssignedRows.mockResolvedValue({ version: BigInt(1), rows: [{ ...row, usage: 'ops_assistant' }] });
  m.repo.readConfigVersion.mockResolvedValue(BigInt(1));
  m.repo.updateProvider.mockResolvedValue('ok');
  m.repo.recordTest.mockResolvedValue('ok');
  m.repo.setAssignment.mockResolvedValue('ok');
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('gate', () => {
  it('uses the sensitive settings:ai-providers action with a super_admin legacy fallback', async () => {
    await GET(req('GET', '/api/settings/ai-providers'));
    expect(m.gate).toHaveBeenCalledWith(expect.anything(), 'settings', 'ai-providers', { legacyRoles: ['super_admin'] });
  });
});

describe('GET /api/settings/ai-providers', () => {
  it('returns the admin view without key material', async () => {
    const res = await GET(req('GET', '/api/settings/ai-providers'));
    expect(res.status).toBe(200);
    const body = await expectNoSecrets(res);
    expect(body.data).toMatchObject({
      secretsKeyConfigured: true,
      allowedHosts: ['api.openai.com', 'api.anthropic.com'],
      providers: [{ id: ID, keyHint: '…77aa', usedBy: ['ops_assistant'] }],
      usages: [
        { usage: 'ops_assistant', source: 'admin', providerName: 'Synthetic GPT', problem: null },
        { usage: 'general_chat', source: 'none', requiresTools: false },
        { usage: 'insights_chat', source: 'none' },
      ],
    });
  });

  it('maps missing tables to 409 naming the migration script', async () => {
    m.repo.listProviders.mockRejectedValue(new AiTablesMissingError());
    const res = await GET(req('GET', '/api/settings/ai-providers'));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/scripts\/add-ai-providers\.ts/);
  });
});

describe('POST /api/settings/ai-providers', () => {
  it('creates a provider and never echoes the key or ciphertext', async () => {
    const res = await POST(req('POST', '/api/settings/ai-providers', validBody));
    expect(res.status).toBe(201);
    await expectNoSecrets(res);
  });

  it('does not charge the probe quota for a request that fails validation', async () => {
    await POST(req('POST', '/api/settings/ai-providers', { ...validBody, apiKey: '' }));
    expect(m.checkRateLimit).not.toHaveBeenCalled();
  });

  it('rejects unknown fields such as supportsTools or keyCiphertext', async () => {
    for (const extra of [{ supportsTools: true }, { keyCiphertext: 'v1:x' }]) {
      const res = await POST(req('POST', '/api/settings/ai-providers', { ...validBody, ...extra }));
      expect(res.status).toBe(400);
    }
    expect(m.probeProvider).not.toHaveBeenCalled();
  });

  it('rejects a key with spaces and a multi-line name', async () => {
    expect((await POST(req('POST', '/api/settings/ai-providers', { ...validBody, apiKey: 'a b' }))).status).toBe(400);
    expect((await POST(req('POST', '/api/settings/ai-providers', { ...validBody, name: 'a\nb' }))).status).toBe(400);
  });

  it('returns 429 when the probe rate limit trips', async () => {
    m.checkRateLimit.mockResolvedValue({ allowed: false, resetIn: 60_000 });
    const res = await POST(req('POST', '/api/settings/ai-providers', validBody));
    expect(res.status).toBe(429);
    expect(m.checkRateLimit).toHaveBeenCalledWith('ai-providers:probe:user:1', { max: 15, windowMs: 15 * 60 * 1000 });
    expect(res.headers.get('Retry-After')).toBe('60');
    expect(m.probeProvider).not.toHaveBeenCalled();
  });

  it('returns 422 with a redacted test message when the probe fails', async () => {
    m.probeProvider.mockResolvedValue({ ...PROBE, ok: false, message: `HTTP 401: bad key ${KEY}` });
    const res = await POST(req('POST', '/api/settings/ai-providers', validBody));
    expect(res.status).toBe(422);
    await expectNoSecrets(res);
    expect(m.repo.insertProvider).not.toHaveBeenCalled();
  });

  it('maps an unexpected error to 500 and logs it redacted', async () => {
    m.repo.insertProvider.mockRejectedValue(new Error(`driver failure near ${KEY}`));
    const res = await POST(req('POST', '/api/settings/ai-providers', validBody));
    expect(res.status).toBe(500);
    await expectNoSecrets(res);
    const logged = JSON.stringify((console.error as unknown as { mock: { calls: unknown[] } }).mock.calls);
    expect(logged).not.toContain(KEY);
  });
});

describe('PUT/DELETE /api/settings/ai-providers/[id]', () => {
  const putBody = { ...validBody, apiKey: '', expectedRowVersion: Buffer.alloc(8, 1).toString('base64') };

  it('rejects a bad UUID with 400 before any work', async () => {
    const res = await PUT(req('PUT', '/api/settings/ai-providers/not-a-uuid', putBody), ctx({ id: 'not-a-uuid' }));
    expect(res.status).toBe(400);
    expect(m.repo.getProvider).not.toHaveBeenCalled();
    const del = await DELETE(req('DELETE', '/api/settings/ai-providers/1'), ctx({ id: '1' }));
    expect(del.status).toBe(400);
  });

  it('saves an edit with a blank key and returns no secrets', async () => {
    const res = await PUT(req('PUT', `/api/settings/ai-providers/${ID}`, putBody), ctx({ id: ID }));
    expect(res.status).toBe(200);
    await expectNoSecrets(res);
  });

  it('requires expectedRowVersion', async () => {
    const res = await PUT(req('PUT', `/api/settings/ai-providers/${ID}`, validBody), ctx({ id: ID }));
    expect(res.status).toBe(400);
  });

  it('refuses to delete an assigned provider with 409', async () => {
    m.repo.deleteProviderIfUnassigned.mockResolvedValue('assigned');
    const res = await DELETE(req('DELETE', `/api/settings/ai-providers/${ID}`), ctx({ id: ID }));
    expect(res.status).toBe(409);
  });
});

describe('POST /api/settings/ai-providers/[id]/test', () => {
  it('rate-limits retests', async () => {
    m.checkRateLimit.mockResolvedValue({ allowed: false, resetIn: 1000 });
    const res = await TEST(req('POST', `/api/settings/ai-providers/${ID}/test`), ctx({ id: ID }));
    expect(res.status).toBe(429);
  });

  it('returns the test result without secrets', async () => {
    m.repo.listAssignments.mockResolvedValue(new Map());
    const res = await TEST(req('POST', `/api/settings/ai-providers/${ID}/test`), ctx({ id: ID }));
    expect(res.status).toBe(200);
    await expectNoSecrets(res);
  });
});

describe('PUT /api/settings/ai-provider-assignments/[usage]', () => {
  it('rejects an unknown usage and a non-uuid provider', async () => {
    expect((await ASSIGN(req('PUT', '/api/settings/ai-provider-assignments/general', { providerId: null }), ctx({ usage: 'general' }))).status).toBe(400);
    expect((await ASSIGN(req('PUT', '/api/settings/ai-provider-assignments/ops_assistant', { providerId: 'x' }), ctx({ usage: 'ops_assistant' }))).status).toBe(400);
  });

  it('refuses a tool-less provider for the Operations Assistant', async () => {
    m.repo.getProvider.mockResolvedValue({ ...row, supports_tools: false });
    const res = await ASSIGN(req('PUT', '/api/settings/ai-provider-assignments/ops_assistant', { providerId: ID }), ctx({ usage: 'ops_assistant' }));
    expect(res.status).toBe(409);
    expect(m.repo.setAssignment).not.toHaveBeenCalled();
  });

  it('assigns a tool-less provider to the General tab (general_chat)', async () => {
    m.repo.getProvider.mockResolvedValue({ ...row, supports_tools: false });
    const res = await ASSIGN(req('PUT', '/api/settings/ai-provider-assignments/general_chat', { providerId: ID }), ctx({ usage: 'general_chat' }));
    expect(res.status).toBe(200);
    expect(m.repo.setAssignment).toHaveBeenCalledWith('general_chat', ID, 'admin@example.com', false);
  });

  it('assigns and returns the full admin view without secrets', async () => {
    const res = await ASSIGN(req('PUT', '/api/settings/ai-provider-assignments/insights_chat', { providerId: ID.toUpperCase() }), ctx({ usage: 'insights_chat' }));
    expect(res.status).toBe(200);
    expect(m.repo.setAssignment).toHaveBeenCalledWith('insights_chat', ID, 'admin@example.com', false);
    await expectNoSecrets(res);
  });
});
