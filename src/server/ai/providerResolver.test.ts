import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const repo = vi.hoisted(() => ({
  loadAssignedRows: vi.fn(),
  readConfigVersion: vi.fn(),
}));
vi.mock('./providerRepo', () => repo);

import { envTarget, invalidateLocalAiCache, resolveAiTarget } from './providerResolver';
import { providerKeyAad, sealSecret } from './secretBox';
import type { AssignedRow } from './providerRepo';
import type { AiUsage } from './types';

const MASTER = randomBytes(32).toString('base64');
const ID = '0b6e2f0a-1c2d-4e3f-8a9b-0c1d2e3f4a5b';
const ENDPOINT = 'https://api.openai.com/v1';
const PROVIDER_KEY = 'sk-synthetic-resolver-key-000000009999';

function row(usage: AiUsage, over: Partial<AssignedRow> = {}): AssignedRow {
  const id = over.id ?? ID;
  const endpoint = over.endpoint ?? ENDPOINT;
  return {
    usage,
    id,
    name: 'Synthetic GPT',
    provider_type: 'openai',
    endpoint,
    model_id: 'gpt-test',
    display_alias: null,
    key_ciphertext: sealSecret(PROVIDER_KEY, providerKeyAad(id, endpoint)).sealed,
    key_hint: '…9999',
    key_kid: 'x',
    supports_tools: true,
    supports_streaming: true,
    token_param: 'max_completion_tokens',
    tool_reasoning_effort: null,
    last_tested_at: null,
    last_test_ok: true,
    last_test_message: null,
    last_test_latency_ms: null,
    updated_at: new Date(),
    updated_by: null,
    row_ver: Buffer.alloc(8),
    ...over,
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-02T00:00:00Z'));
  vi.stubEnv('FLEETOPS_AI_SECRETS_KEY', MASTER);
  vi.stubEnv('FLEETOPS_AI_SECRETS_KEY_PREVIOUS', '');
  vi.stubEnv('FLEETOPS_AI_ALLOWED_HOSTS', '');
  vi.stubEnv('ANTHROPIC_API_KEY', '');
  vi.stubEnv('OPENAI_API_KEY', '');
  repo.loadAssignedRows.mockReset();
  repo.readConfigVersion.mockReset();
  invalidateLocalAiCache();
  (globalThis as { __fleetopsAiCache?: unknown }).__fleetopsAiCache = undefined;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('envTarget', () => {
  it('keeps Anthropic > OpenAI precedence', () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-env');
    vi.stubEnv('OPENAI_API_KEY', 'sk-openai-env');
    expect(envTarget('ops_assistant')?.type).toBe('anthropic');
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    expect(envTarget('insights_chat')?.type).toBe('openai');
    vi.stubEnv('OPENAI_API_KEY', ' ');
    expect(envTarget('insights_chat')).toBeNull();
  });
});

describe('resolveAiTarget', () => {
  it('falls back to env when no assignment exists', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-env');
    repo.loadAssignedRows.mockResolvedValue({ version: BigInt(1), rows: [] });
    const r = await resolveAiTarget('ops_assistant');
    expect(r).toMatchObject({ kind: 'ok', target: { source: 'env', type: 'anthropic' } });
  });

  it('is unconfigured with no assignment and no env key', async () => {
    repo.loadAssignedRows.mockResolvedValue({ version: BigInt(1), rows: [] });
    expect(await resolveAiTarget('insights_chat')).toEqual({ kind: 'unconfigured' });
  });

  it('returns the admin target with the decrypted key', async () => {
    repo.loadAssignedRows.mockResolvedValue({ version: BigInt(1), rows: [row('ops_assistant')] });
    const r = await resolveAiTarget('ops_assistant');
    expect(r).toMatchObject({ kind: 'ok', target: { source: 'admin', providerId: ID, apiKey: PROVIDER_KEY, tokenParam: 'max_completion_tokens' } });
  });

  it('returns assignment-error (not env) when the key cannot be decrypted', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-env');
    const r0 = row('ops_assistant');
    repo.loadAssignedRows.mockResolvedValue({ version: BigInt(1), rows: [r0] });
    vi.stubEnv('FLEETOPS_AI_SECRETS_KEY', randomBytes(32).toString('base64'));
    const r = await resolveAiTarget('ops_assistant');
    expect(r.kind).toBe('assignment-error');
    if (r.kind === 'assignment-error') {
      expect(r.providerName).toBe('Synthetic GPT');
      expect(r.problem).toBe("the configured AI provider's saved key cannot be used.");
      expect(r.problem).not.toMatch(/FLEETOPS|SECRETS_KEY/);
      expect(r.detail).toMatch(/cannot be decrypted/);
    }
  });

  it('returns assignment-error when the endpoint was edited in the DB (AAD binding)', async () => {
    const tampered = { ...row('insights_chat'), endpoint: 'https://api.anthropic.com' };
    repo.loadAssignedRows.mockResolvedValue({ version: BigInt(1), rows: [tampered] });
    const r = await resolveAiTarget('insights_chat');
    expect(r.kind).toBe('assignment-error');
  });

  it('returns assignment-error when the host is no longer approved', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-openai-env');
    vi.stubEnv('FLEETOPS_AI_ALLOWED_HOSTS', 'api.anthropic.com');
    repo.loadAssignedRows.mockResolvedValue({ version: BigInt(1), rows: [row('insights_chat')] });
    const r = await resolveAiTarget('insights_chat');
    expect(r).toMatchObject({
      kind: 'assignment-error',
      problem: "the configured AI provider's endpoint is not approved.",
      detail: expect.stringMatching(/api\.openai\.com.*FLEETOPS_AI_ALLOWED_HOSTS/),
    });
    if (r.kind === 'assignment-error') expect(r.problem).not.toMatch(/openai\.com|FLEETOPS/);
  });

  it('returns assignment-error for an ops row without tools', async () => {
    repo.loadAssignedRows.mockResolvedValue({ version: BigInt(1), rows: [row('ops_assistant', { supports_tools: false })] });
    const r = await resolveAiTarget('ops_assistant');
    expect(r).toMatchObject({ kind: 'assignment-error', problem: expect.stringMatching(/tool calling/) });
  });

  it('serves general_chat from an assigned provider without tool calling', async () => {
    repo.loadAssignedRows.mockResolvedValue({ version: BigInt(1), rows: [row('general_chat', { supports_tools: false })] });
    const r = await resolveAiTarget('general_chat');
    expect(r).toMatchObject({ kind: 'ok', target: { source: 'admin', providerId: ID, supportsTools: false } });
  });

  it('falls back to env for an unassigned general_chat, Anthropic first', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-env');
    vi.stubEnv('OPENAI_API_KEY', 'sk-openai-env');
    repo.loadAssignedRows.mockResolvedValue({ version: BigInt(1), rows: [row('ops_assistant')] });
    expect(await resolveAiTarget('general_chat')).toMatchObject({ kind: 'ok', target: { source: 'env', type: 'anthropic' } });
  });

  it('returns assignment-error (never env) for an unusable general_chat assignment', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-env');
    vi.stubEnv('FLEETOPS_AI_ALLOWED_HOSTS', 'api.anthropic.com');
    repo.loadAssignedRows.mockResolvedValue({ version: BigInt(1), rows: [row('general_chat')] });
    expect(await resolveAiTarget('general_chat')).toMatchObject({ kind: 'assignment-error', providerName: 'Synthetic GPT' });
  });

  it('serves from cache within 5 s, then revalidates and reloads on a version bump', async () => {
    repo.loadAssignedRows.mockResolvedValue({ version: BigInt(1), rows: [row('ops_assistant')] });
    repo.readConfigVersion.mockResolvedValue(BigInt(1));
    await resolveAiTarget('ops_assistant');
    await resolveAiTarget('ops_assistant');
    expect(repo.loadAssignedRows).toHaveBeenCalledTimes(1);
    expect(repo.readConfigVersion).not.toHaveBeenCalled();

    vi.setSystemTime(Date.now() + 6_000);
    await resolveAiTarget('ops_assistant');
    expect(repo.readConfigVersion).toHaveBeenCalledTimes(1);
    expect(repo.loadAssignedRows).toHaveBeenCalledTimes(1);

    vi.setSystemTime(Date.now() + 6_000);
    repo.readConfigVersion.mockResolvedValue(BigInt(2));
    repo.loadAssignedRows.mockResolvedValue({ version: BigInt(2), rows: [] });
    vi.stubEnv('OPENAI_API_KEY', 'sk-openai-env');
    const r = await resolveAiTarget('ops_assistant');
    expect(repo.loadAssignedRows).toHaveBeenCalledTimes(2);
    expect(r).toMatchObject({ kind: 'ok', target: { source: 'env' } });
  });

  it('forces a reload after the 60 s hard TTL even with an unchanged version', async () => {
    repo.loadAssignedRows.mockResolvedValue({ version: BigInt(1), rows: [] });
    repo.readConfigVersion.mockResolvedValue(BigInt(1));
    await resolveAiTarget('insights_chat');
    vi.setSystemTime(Date.now() + 61_000);
    await resolveAiTarget('insights_chat');
    expect(repo.loadAssignedRows).toHaveBeenCalledTimes(2);
  });

  it('shares one in-flight load between concurrent callers', async () => {
    repo.loadAssignedRows.mockResolvedValue({ version: BigInt(1), rows: [] });
    await Promise.all([resolveAiTarget('ops_assistant'), resolveAiTarget('insights_chat'), resolveAiTarget('ops_assistant')]);
    expect(repo.loadAssignedRows).toHaveBeenCalledTimes(1);
  });

  it('falls back to env with a single warning when the DB fails and nothing was assigned', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-env');
    repo.loadAssignedRows.mockRejectedValue(new Error('Invalid object name fc_ai_settings_meta'));
    expect(await resolveAiTarget('ops_assistant')).toMatchObject({ kind: 'ok', target: { source: 'env' } });
    expect(await resolveAiTarget('ops_assistant')).toMatchObject({ kind: 'ok', target: { source: 'env' } });
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('refuses env after an admin-write invalidation when the DB then fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-env');
    repo.loadAssignedRows.mockResolvedValue({ version: BigInt(1), rows: [row('ops_assistant')] });
    expect(await resolveAiTarget('ops_assistant')).toMatchObject({ kind: 'ok', target: { source: 'admin' } });
    invalidateLocalAiCache();
    repo.loadAssignedRows.mockRejectedValue(new Error('ECONNRESET'));
    repo.readConfigVersion.mockRejectedValue(new Error('ECONNRESET'));
    const r = await resolveAiTarget('ops_assistant');
    expect(r.kind).toBe('assignment-error');
    // A usage that was never assigned may still use env.
    expect(await resolveAiTarget('insights_chat')).toMatchObject({ kind: 'ok', target: { source: 'env' } });
  });

  it('refuses env after a known assignment when the DB later fails, and does not poison the cache', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-env');
    repo.loadAssignedRows.mockResolvedValue({ version: BigInt(1), rows: [row('ops_assistant')] });
    await resolveAiTarget('ops_assistant');
    vi.setSystemTime(Date.now() + 61_000);
    repo.loadAssignedRows.mockRejectedValue(new Error('ECONNRESET'));
    const r = await resolveAiTarget('ops_assistant');
    expect(r).toMatchObject({ kind: 'assignment-error', problem: expect.stringMatching(/temporarily unavailable/) });

    repo.loadAssignedRows.mockResolvedValue({ version: BigInt(1), rows: [row('ops_assistant')] });
    expect(await resolveAiTarget('ops_assistant')).toMatchObject({ kind: 'ok', target: { source: 'admin' } });
  });
});
