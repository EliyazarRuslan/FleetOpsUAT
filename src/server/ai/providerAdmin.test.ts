import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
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
  },
  probeProvider: vi.fn(),
  logActionAudit: vi.fn(),
  resolveAiTarget: vi.fn(),
  checkRateLimit: vi.fn(),
}));

vi.mock('./providerRepo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./providerRepo')>()),
  ...m.repo,
}));
vi.mock('./providerProbe', () => ({ probeProvider: m.probeProvider }));
vi.mock('@/server/audit', () => ({ logActionAudit: m.logActionAudit }));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: m.checkRateLimit }));
vi.mock('./providerResolver', () => ({ resolveAiTarget: m.resolveAiTarget, invalidateLocalAiCache: vi.fn() }));

import {
  assignUsage,
  createProvider,
  deleteProvider,
  ENDPOINT_CHANGED_NEEDS_KEY,
  OPS_NEEDS_TOOLS,
  getAdminView,
  retestProvider,
  ROW_VERSION_CONFLICT,
  updateProviderById,
  type ProviderInput,
} from './providerAdmin';
import { DuplicateProviderNameError, type ProviderRow } from './providerRepo';
import type { ProbeResult } from './providerProbe';
import { currentKid, keyHint, openSecret, providerKeyAad, sealSecret } from './secretBox';

const MASTER = randomBytes(32).toString('base64');
const ID = '9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a';
const KEY = 'sk-synthetic-admin-key-0000000000004321';
const NEW_KEY = 'sk-synthetic-admin-key-replacement-8765';
const ACTOR = { userId: 1, email: 'admin@example.com' };
const OK_PROBE: ProbeResult = {
  ok: true, supportsTools: true, supportsStreaming: true, tokenParam: 'max_completion_tokens',
  toolReasoningEffort: null, latencyMs: 120, message: 'Connected in 120 ms · tool calling supported · streaming supported.',
};
const input: ProviderInput = {
  name: 'Synthetic GPT', type: 'openai', endpoint: '', apiKey: KEY, modelId: 'gpt-test', displayAlias: null,
};

function storedRow(over: Partial<ProviderRow> = {}): ProviderRow {
  const endpoint = over.endpoint ?? 'https://api.openai.com/v1';
  const sealed = sealSecret(KEY, providerKeyAad(ID, endpoint));
  return {
    id: ID, name: 'Synthetic GPT', provider_type: 'openai', endpoint, model_id: 'gpt-test', display_alias: null,
    key_ciphertext: sealed.sealed, key_hint: keyHint(KEY), key_kid: sealed.kid, supports_tools: true,
    supports_streaming: true, token_param: 'max_completion_tokens', tool_reasoning_effort: null,
    last_tested_at: new Date(), last_test_ok: true, last_test_message: 'ok', last_test_latency_ms: 100,
    updated_at: new Date(), updated_by: 'admin@example.com', row_ver: Buffer.from('AAAAAAAAB9E=', 'base64'),
    ...over,
  };
}

let logSpies: ReturnType<typeof vi.spyOn>[] = [];

/** API responses: no key and no ciphertext (the `…abcd` hint is allowed by design). */
function assertNoSecrets(value: unknown, extra: string[] = []) {
  const text = JSON.stringify(value);
  for (const needle of [KEY, NEW_KEY, 'v1:', ...extra]) {
    expect(text).not.toContain(needle);
  }
}

/** Audit rows and logs: not even the hint. */
function assertAuditAndLogsClean() {
  const hints = [keyHint(KEY), keyHint(NEW_KEY)];
  assertNoSecrets(m.logActionAudit.mock.calls, hints);
  for (const spy of logSpies) assertNoSecrets(spy.mock.calls, hints);
}

beforeEach(() => {
  vi.stubEnv('FLEETOPS_AI_SECRETS_KEY', MASTER);
  vi.stubEnv('FLEETOPS_AI_SECRETS_KEY_PREVIOUS', '');
  vi.stubEnv('FLEETOPS_AI_ALLOWED_HOSTS', '');
  for (const fn of Object.values(m.repo)) fn.mockReset();
  m.probeProvider.mockReset().mockResolvedValue(OK_PROBE);
  m.logActionAudit.mockReset().mockResolvedValue(undefined);
  m.resolveAiTarget.mockReset().mockResolvedValue({ kind: 'unconfigured' });
  m.repo.providerNameTaken.mockResolvedValue(false);
  m.repo.recordTest.mockResolvedValue('ok');
  m.checkRateLimit.mockReset().mockResolvedValue({ allowed: true, resetIn: 0 });
  m.repo.listAssignments.mockResolvedValue(new Map());
  m.repo.listProviders.mockResolvedValue([]);
  logSpies = (['log', 'info', 'warn', 'error'] as const).map((k) => vi.spyOn(console, k).mockImplementation(() => undefined));
});
afterEach(() => {
  vi.unstubAllEnvs();
  for (const s of logSpies) s.mockRestore();
});

describe('createProvider', () => {
  it('tests, then saves a sealed key and audits without secrets', async () => {
    m.repo.getProvider.mockImplementation(async () => storedRow());
    const r = await createProvider(input, ACTOR);
    expect(r.status).toBe(201);
    expect(m.probeProvider).toHaveBeenCalledWith({ type: 'openai', endpoint: 'https://api.openai.com/v1', apiKey: KEY, model: 'gpt-test' });
    const [record] = m.repo.insertProvider.mock.calls[0];
    expect(record.keyCiphertext.startsWith('v1:')).toBe(true);
    expect(openSecret(record.keyCiphertext, providerKeyAad(record.id, record.endpoint))).toBe(KEY);
    expect(record.keyHint).toBe('…4321');
    expect(record.capabilities).toMatchObject({ supportsTools: true, tokenParam: 'max_completion_tokens' });
    expect(m.logActionAudit).toHaveBeenCalledWith(ACTOR, expect.objectContaining({ action: 'CREATE', recordTable: 'fc_ai_providers' }));
    assertNoSecrets(r, ['key_ciphertext', 'keyCiphertext']);
    assertAuditAndLogsClean();
  });

  it('returns 422, writes nothing and audits nothing when the probe fails', async () => {
    m.probeProvider.mockResolvedValue({ ...OK_PROBE, ok: false, message: `HTTP 401: Incorrect API key provided: ${KEY}` });
    const r = await createProvider(input, ACTOR);
    expect(r.status).toBe(422);
    expect(m.repo.insertProvider).not.toHaveBeenCalled();
    expect(m.logActionAudit).not.toHaveBeenCalled();
    assertNoSecrets(r);
  });

  it('requires a key on create', async () => {
    const r = await createProvider({ ...input, apiKey: '' }, ACTOR);
    expect(r.status).toBe(400);
    expect(m.probeProvider).not.toHaveBeenCalled();
  });

  it('rejects a host outside the allowlist before probing', async () => {
    const r = await createProvider({ ...input, type: 'openai_compatible', endpoint: 'https://evil.example.org/v1' }, ACTOR);
    expect(r).toMatchObject({ status: 400, error: expect.stringMatching(/FLEETOPS_AI_ALLOWED_HOSTS/) });
    expect(m.probeProvider).not.toHaveBeenCalled();
  });

  it('returns 503 when the secrets key is missing', async () => {
    vi.stubEnv('FLEETOPS_AI_SECRETS_KEY', '');
    const r = await createProvider(input, ACTOR);
    expect(r).toMatchObject({ status: 503, error: expect.stringMatching(/FLEETOPS_AI_SECRETS_KEY/) });
    assertNoSecrets(r, [MASTER]);
  });

  it('maps a duplicate name to 409', async () => {
    m.repo.insertProvider.mockRejectedValue(new DuplicateProviderNameError());
    expect((await createProvider(input, ACTOR)).status).toBe(409);
  });
});

describe('updateProviderById', () => {
  const rowVersion = 'AAAAAAAAB9E=';

  it('keeps the existing key when the key field is blank', async () => {
    m.repo.getProvider.mockImplementation(async () => storedRow());
    m.repo.updateProvider.mockResolvedValue('ok');
    const r = await updateProviderById(ID, { ...input, apiKey: '', modelId: 'gpt-test-2', expectedRowVersion: rowVersion }, ACTOR);
    expect(r.status).toBe(200);
    expect(m.probeProvider.mock.calls[0][0].apiKey).toBe(KEY);
    const [, rv, record] = m.repo.updateProvider.mock.calls[0];
    expect(Buffer.isBuffer(rv)).toBe(true);
    expect(record.keyHint).toBe('…4321');
    expect(openSecret(record.keyCiphertext, providerKeyAad(ID, record.endpoint))).toBe(KEY);
    const audit = m.logActionAudit.mock.calls[0][1];
    expect(JSON.parse(audit.newValue)).toEqual({ modelId: 'gpt-test-2', keyReplaced: false });
    assertNoSecrets(r);
    assertAuditAndLogsClean();
  });

  it('rejects an endpoint change without a new key', async () => {
    vi.stubEnv('FLEETOPS_AI_ALLOWED_HOSTS', 'api.openai.com,llm.example.com');
    m.repo.getProvider.mockImplementation(async () => storedRow());
    const r = await updateProviderById(ID, { ...input, type: 'openai', endpoint: 'https://llm.example.com/v1', apiKey: '', expectedRowVersion: rowVersion }, ACTOR);
    expect(r).toEqual({ status: 400, error: ENDPOINT_CHANGED_NEEDS_KEY });
    expect(m.probeProvider).not.toHaveBeenCalled();
  });

  it('rejects a type change without a new key', async () => {
    m.repo.getProvider.mockImplementation(async () => storedRow());
    const r = await updateProviderById(ID, { ...input, type: 'openai_compatible', endpoint: 'https://api.openai.com/v1', apiKey: '', expectedRowVersion: rowVersion }, ACTOR);
    expect(r).toEqual({ status: 400, error: ENDPOINT_CHANGED_NEEDS_KEY });
  });

  it('accepts an endpoint change with a new key and binds the new endpoint', async () => {
    vi.stubEnv('FLEETOPS_AI_ALLOWED_HOSTS', 'api.openai.com,llm.example.com');
    m.repo.getProvider.mockImplementation(async () => storedRow());
    m.repo.updateProvider.mockResolvedValue('ok');
    const r = await updateProviderById(ID, { ...input, type: 'openai_compatible', endpoint: 'https://llm.example.com/v1', apiKey: NEW_KEY, expectedRowVersion: rowVersion }, ACTOR);
    expect(r.status).toBe(200);
    const record = m.repo.updateProvider.mock.calls[0][2];
    expect(openSecret(record.keyCiphertext, providerKeyAad(ID, 'https://llm.example.com/v1'))).toBe(NEW_KEY);
    expect(JSON.parse(m.logActionAudit.mock.calls[0][1].newValue).keyReplaced).toBe(true);
    assertAuditAndLogsClean();
  });

  it('refuses to save an ops-assigned provider that loses tools (409, nothing saved)', async () => {
    m.repo.getProvider.mockImplementation(async () => storedRow());
    m.repo.listAssignments.mockResolvedValue(new Map([['ops_assistant', ID]]));
    m.probeProvider.mockResolvedValue({ ...OK_PROBE, supportsTools: false });
    const r = await updateProviderById(ID, { ...input, apiKey: '', expectedRowVersion: rowVersion }, ACTOR);
    expect(r.status).toBe(409);
    expect(m.repo.updateProvider).not.toHaveBeenCalled();
    expect(m.logActionAudit).not.toHaveBeenCalled();
  });

  it('maps the in-UPDATE ops tool guard (assign raced the edit) to 409', async () => {
    m.repo.getProvider.mockImplementation(async () => storedRow());
    m.probeProvider.mockResolvedValue({ ...OK_PROBE, supportsTools: false });
    m.repo.updateProvider.mockResolvedValue('ops-needs-tools');
    const r = await updateProviderById(ID, { ...input, apiKey: '', expectedRowVersion: rowVersion }, ACTOR);
    expect(r).toMatchObject({ status: 409, error: OPS_NEEDS_TOOLS });
    expect(m.logActionAudit).not.toHaveBeenCalled();
  });

  it('maps a row_ver mismatch to 409', async () => {
    m.repo.getProvider.mockImplementation(async () => storedRow());
    m.repo.updateProvider.mockResolvedValue('conflict');
    const r = await updateProviderById(ID, { ...input, apiKey: '', expectedRowVersion: rowVersion }, ACTOR);
    expect(r).toMatchObject({ status: 409, error: ROW_VERSION_CONFLICT });
    expect(m.logActionAudit).not.toHaveBeenCalled();
  });

  it('returns 400 with the decrypt message when the stored key cannot be opened', async () => {
    m.repo.getProvider.mockResolvedValue(storedRow());
    vi.stubEnv('FLEETOPS_AI_SECRETS_KEY', randomBytes(32).toString('base64'));
    const r = await updateProviderById(ID, { ...input, apiKey: '', expectedRowVersion: rowVersion }, ACTOR);
    expect(r).toMatchObject({ status: 400, error: expect.stringMatching(/cannot be decrypted/) });
  });

  it('returns 404 for an unknown provider', async () => {
    m.repo.getProvider.mockResolvedValue(null);
    expect((await updateProviderById(ID, { ...input, expectedRowVersion: rowVersion }, ACTOR)).status).toBe(404);
  });
});

describe('retestProvider', () => {
  it('records the result and audits the test without secrets', async () => {
    m.repo.getProvider.mockImplementation(async () => storedRow());
    const r = await retestProvider(ID, ACTOR);
    expect(r.status).toBe(200);
    expect(m.repo.recordTest).toHaveBeenCalledWith(ID, Buffer.from('AAAAAAAAB9E=', 'base64'), expect.objectContaining({ ok: true }), expect.anything(), false, ACTOR.email);
    expect(m.logActionAudit.mock.calls[0][1]).toMatchObject({ fieldName: 'last_test', action: 'UPDATE' });
    assertAuditAndLogsClean();
  });

  it('keeps the stored tool flag and warns (409) when the ops provider stops calling tools', async () => {
    m.repo.getProvider.mockImplementation(async () => storedRow());
    m.repo.listAssignments.mockResolvedValue(new Map([['ops_assistant', ID]]));
    m.probeProvider.mockResolvedValue({ ...OK_PROBE, supportsTools: false });
    const r = await retestProvider(ID, ACTOR);
    expect(r.status).toBe(409);
    expect(m.repo.recordTest.mock.calls[0][4]).toBe(true);
  });

  it('returns 409 and audits nothing when the row changed during the retest (row_ver guard)', async () => {
    m.repo.getProvider.mockImplementation(async () => storedRow());
    m.repo.recordTest.mockResolvedValue('conflict');
    const r = await retestProvider(ID, ACTOR);
    expect(r).toMatchObject({ status: 409, error: ROW_VERSION_CONFLICT });
    expect(m.logActionAudit).not.toHaveBeenCalled();
  });

  it('returns 404 when the provider vanished during the retest', async () => {
    m.repo.getProvider.mockImplementation(async () => storedRow());
    m.repo.recordTest.mockResolvedValue('missing');
    expect((await retestProvider(ID, ACTOR)).status).toBe(404);
  });

  it('redacts the key from a failed probe message before storing it', async () => {
    m.repo.getProvider.mockImplementation(async () => storedRow());
    m.probeProvider.mockResolvedValue({ ...OK_PROBE, ok: false, message: `HTTP 401: bad key ${KEY}` });
    const r = await retestProvider(ID, ACTOR);
    expect(r.status).toBe(200);
    assertNoSecrets(m.repo.recordTest.mock.calls);
    assertNoSecrets(r);
    assertAuditAndLogsClean();
  });
});

describe('deleteProvider', () => {
  it('refuses to delete an assigned provider', async () => {
    m.repo.getProvider.mockImplementation(async () => storedRow());
    m.repo.deleteProviderIfUnassigned.mockResolvedValue('assigned');
    const r = await deleteProvider(ID, ACTOR);
    expect(r.status).toBe(409);
    expect(m.logActionAudit).not.toHaveBeenCalled();
  });

  it('refuses to delete a provider assigned only to the General tab', async () => {
    m.repo.getProvider.mockImplementation(async () => storedRow());
    m.repo.listAssignments.mockResolvedValue(new Map([['general_chat', ID]]));
    m.repo.deleteProviderIfUnassigned.mockResolvedValue('assigned');
    const r = await deleteProvider(ID, ACTOR);
    expect(r).toMatchObject({ status: 409, error: expect.stringMatching(/assigned to a chat/) });
  });

  it('deletes and audits an unassigned provider', async () => {
    m.repo.getProvider.mockImplementation(async () => storedRow());
    m.repo.deleteProviderIfUnassigned.mockResolvedValue('deleted');
    const r = await deleteProvider(ID, ACTOR);
    expect(r).toEqual({ status: 200, data: { id: ID } });
    expect(m.logActionAudit.mock.calls[0][1]).toMatchObject({ action: 'DELETE', recordId: ID });
    assertAuditAndLogsClean();
  });
});

describe('assignUsage', () => {
  it('rejects a tool-less provider for the Operations Assistant', async () => {
    m.repo.getProvider.mockImplementation(async () => storedRow({ supports_tools: false }));
    const r = await assignUsage('ops_assistant', ID, ACTOR);
    expect(r.status).toBe(409);
    expect(m.repo.setAssignment).not.toHaveBeenCalled();
  });

  it('rejects a provider whose last test failed', async () => {
    m.repo.getProvider.mockImplementation(async () => storedRow({ last_test_ok: false }));
    expect((await assignUsage('insights_chat', ID, ACTOR)).status).toBe(409);
  });

  it('maps a DB-side ineligible verdict to 409', async () => {
    m.repo.getProvider.mockImplementation(async () => storedRow());
    m.repo.setAssignment.mockResolvedValue('ineligible');
    expect((await assignUsage('ops_assistant', ID, ACTOR)).status).toBe(409);
  });

  it('assigns, passes the tool requirement to the DB guard and audits', async () => {
    m.repo.getProvider.mockImplementation(async () => storedRow());
    m.repo.setAssignment.mockResolvedValue('ok');
    const r = await assignUsage('ops_assistant', ID, ACTOR);
    expect(r.status).toBe(200);
    expect(m.repo.setAssignment).toHaveBeenCalledWith('ops_assistant', ID, ACTOR.email, true);
    expect(m.logActionAudit.mock.calls[0][1]).toMatchObject({
      action: 'UPDATE', recordTable: 'fc_ai_provider_assignments', recordId: 'ops_assistant',
      summary: 'Operations Assistant now uses "Synthetic GPT"',
    });
    assertAuditAndLogsClean();
  });

  it('assigns a tool-less provider to the General tab without the DB tool guard', async () => {
    m.repo.getProvider.mockImplementation(async () => storedRow({ supports_tools: false }));
    m.repo.setAssignment.mockResolvedValue('ok');
    const r = await assignUsage('general_chat', ID, ACTOR);
    expect(r.status).toBe(200);
    expect(m.repo.setAssignment).toHaveBeenCalledWith('general_chat', ID, ACTOR.email, false);
    expect(m.logActionAudit.mock.calls[0][1]).toMatchObject({ recordId: 'general_chat', summary: 'General chat now uses "Synthetic GPT"' });
  });

  it('clears an assignment back to env', async () => {
    m.repo.setAssignment.mockResolvedValue('ok');
    const r = await assignUsage('insights_chat', null, ACTOR);
    expect(r.status).toBe(200);
    expect(m.logActionAudit.mock.calls[0][1].summary).toBe('AI Insights chat set back to environment settings');
  });
});

describe('getAdminView', () => {
  it('shows admins the detailed problem, not the generic chat-user text', async () => {
    m.repo.listAssignments.mockResolvedValue(new Map([['ops_assistant', ID]]));
    m.resolveAiTarget.mockImplementation(async (usage: string) => (usage === 'ops_assistant'
      ? { kind: 'assignment-error', providerName: 'Synthetic GPT', problem: "the configured AI provider's endpoint is not approved.", detail: 'api.example.com is not an approved AI host. Add it to FLEETOPS_AI_ALLOWED_HOSTS.' }
      : { kind: 'unconfigured' }));
    const view = await getAdminView();
    expect(view.usages[0].problem).toMatch(/FLEETOPS_AI_ALLOWED_HOSTS/);
  });

  it('lists a usage view for every chat, general_chat included, without a tool requirement', async () => {
    m.repo.listAssignments.mockResolvedValue(new Map([['general_chat', ID]]));
    m.resolveAiTarget.mockResolvedValue({ kind: 'unconfigured' });
    const view = await getAdminView();
    expect(view.usages.map((u) => u.usage)).toEqual(['ops_assistant', 'general_chat', 'insights_chat']);
    expect(view.usages[1]).toMatchObject({ label: 'General chat', requiresTools: false });
  });

  it('exposes no key material and flags rows sealed with another kid', async () => {
    const row = storedRow();
    m.repo.listProviders.mockResolvedValue([{ ...row, key_kid: 'deadbeef' }]);
    m.repo.listAssignments.mockResolvedValue(new Map([['insights_chat', ID]]));
    const view = await getAdminView();
    expect(view.secretsKeyConfigured).toBe(true);
    expect(view.currentKid).toBe(currentKid());
    expect(view.providers[0]).toMatchObject({ keyHint: '…4321', keyNeedsRotation: true, usedBy: ['insights_chat'] });
    const json = JSON.stringify(view);
    expect(json).not.toContain(KEY);
    expect(json).not.toContain(row.key_ciphertext);
    expect(json).not.toContain('key_ciphertext');
    expect(json).not.toContain('deadbeef');
  });
});

describe('probe quota', () => {
  const WINDOW = 15 * 60 * 1000;

  it('charges the per-admin (15) and global (60) limits only when a probe runs', async () => {
    m.repo.getProvider.mockImplementation(async () => storedRow());
    await createProvider(input, ACTOR);
    expect(m.checkRateLimit).toHaveBeenCalledWith('ai-providers:probe:user:1', { max: 15, windowMs: WINDOW });
    expect(m.checkRateLimit).toHaveBeenCalledWith('ai-providers:probe:global', { max: 60, windowMs: WINDOW });
    expect(m.probeProvider).toHaveBeenCalledTimes(1);
  });

  it('does not consume quota on cheap validation failures', async () => {
    vi.stubEnv('FLEETOPS_AI_ALLOWED_HOSTS', 'api.openai.com,llm.example.com');
    m.repo.getProvider.mockResolvedValue(storedRow());
    await createProvider({ ...input, apiKey: '' }, ACTOR);
    await createProvider({ ...input, type: 'openai_compatible', endpoint: 'https://evil.example.org/v1' }, ACTOR);
    m.repo.providerNameTaken.mockResolvedValueOnce(true);
    await createProvider(input, ACTOR);
    await updateProviderById(ID, { ...input, endpoint: 'https://llm.example.com/v1', type: 'openai_compatible', apiKey: '', expectedRowVersion: 'AAAAAAAAB9E=' }, ACTOR);
    expect(m.checkRateLimit).not.toHaveBeenCalled();
    expect(m.probeProvider).not.toHaveBeenCalled();
  });

  it('returns 429 without probing when the per-admin limit trips', async () => {
    m.checkRateLimit.mockResolvedValueOnce({ allowed: false, resetIn: 90_000 });
    const r = await createProvider(input, ACTOR);
    expect(r).toMatchObject({ status: 429, retryAfterSec: 90 });
    expect(m.probeProvider).not.toHaveBeenCalled();
  });

  it('returns 429 without probing when the global limit trips (retest too)', async () => {
    m.repo.getProvider.mockResolvedValue(storedRow());
    m.checkRateLimit
      .mockResolvedValueOnce({ allowed: true, resetIn: 0 })
      .mockResolvedValueOnce({ allowed: false, resetIn: 1_000 });
    const r = await retestProvider(ID, ACTOR);
    expect(r.status).toBe(429);
    expect(m.probeProvider).not.toHaveBeenCalled();
    expect(m.repo.recordTest).not.toHaveBeenCalled();
  });
});
