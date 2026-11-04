/**
 * Service behind /api/settings/ai-providers and ai-provider-assignments.
 *
 * Test-and-save: nothing is persisted unless the live probe passes. Keys are
 * sealed per row (AAD = id + endpoint); only a hint is ever returned. Every
 * successful write invalidates the local resolver cache and writes an audit
 * entry built from an allowlist of safe fields (never a key, hint or
 * ciphertext). Failed saves are not audited.
 */
import { randomUUID } from 'node:crypto';
import { logActionAudit } from '@/server/audit';
import { checkEndpoint, describeHostPolicy, loadHostPolicy } from './hostPolicy';
import { consumeProbeQuota } from './probeQuota';
import { probeProvider, type ProbeResult } from './providerProbe';
import {
  deleteProviderIfUnassigned,
  DuplicateProviderNameError,
  getProvider,
  insertProvider,
  listAssignments,
  listProviders,
  providerNameTaken,
  recordTest,
  setAssignment,
  updateProvider,
  type ProviderRecord,
  type ProviderRow,
  type UpdateOutcome,
} from './providerRepo';
import { invalidateLocalAiCache, resolveAiTarget } from './providerResolver';
import {
  toProbeView,
  toProviderView,
  type AiProviderView,
  type AiProvidersAdminView,
  type AiUsageView,
  type ProbeResultView,
} from './providerViews';
import { safeProviderMessage } from './redact';
import {
  currentKid,
  hasSecretsKey,
  keyHint,
  openSecret,
  providerKeyAad,
  sealSecret,
  SECRETS_KEY_ENV,
  UNDECRYPTABLE_MESSAGE,
} from './secretBox';
import { AI_USAGES, USAGE_META, type AiProviderType, type AiUsage } from './types';

export interface AuditActor {
  userId: number;
  email: string;
  fullName?: string;
}

export interface ProviderInput {
  name: string;
  type: AiProviderType;
  endpoint: string;
  apiKey: string;
  modelId: string;
  displayAlias: string | null;
}

export type Outcome<T> =
  | { status: 200 | 201; data: T }
  | { status: 400 | 404 | 409 | 422 | 503; error: string; data?: { test?: ProbeResultView } }
  | { status: 429; error: string; retryAfterSec: number };

const TOO_MANY_PROBES = 'Too many connection tests. Try again shortly.';

/** Charges the probe quota; returns a 429 outcome when it is exhausted. */
async function probeQuotaBlocked(actor: AuditActor): Promise<{ status: 429; error: string; retryAfterSec: number } | null> {
  const quota = await consumeProbeQuota(actor.userId);
  return quota.ok ? null : { status: 429, error: TOO_MANY_PROBES, retryAfterSec: quota.retryAfterSec };
}

export const SECRETS_KEY_MISSING = `${SECRETS_KEY_ENV} is not configured on the server. Set it and restart to add or edit providers.`;
export const ENDPOINT_CHANGED_NEEDS_KEY = 'The endpoint changed: enter the API key again.';
export const ROW_VERSION_CONFLICT = 'Someone else changed this provider. Reload and try again.';
export const OPS_NEEDS_TOOLS =
  'This provider is assigned to the Operations Assistant, which needs tool calling, and the new settings do not support it. Nothing was saved.';
const DUPLICATE_NAME = 'A provider with this name already exists.';
const NOT_FOUND = 'Provider not found.';

/* --------------------------------- views --------------------------------- */

function usedByMap(assignments: Map<AiUsage, string>): Map<string, AiUsage[]> {
  const map = new Map<string, AiUsage[]>();
  for (const [usage, providerId] of assignments) {
    map.set(providerId, [...(map.get(providerId) ?? []), usage]);
  }
  return map;
}

async function usageView(usage: AiUsage, assignedId: string | undefined): Promise<AiUsageView> {
  const meta = USAGE_META[usage];
  const base = { usage, label: meta.label, requiresTools: meta.requiresTools };
  const r = await resolveAiTarget(usage);
  if (r.kind === 'ok') {
    return {
      ...base,
      source: r.target.source,
      providerId: r.target.providerId,
      providerName: r.target.providerName,
      model: r.target.displayAlias ?? r.target.model,
      problem: null,
    };
  }
  if (r.kind === 'unconfigured') {
    return { ...base, source: 'none', providerId: null, providerName: null, model: null, problem: null };
  }
  return { ...base, source: 'admin', providerId: assignedId ?? null, providerName: r.providerName, model: null, problem: r.detail };
}

export async function getAdminView(): Promise<AiProvidersAdminView> {
  const [rows, assignments] = await Promise.all([listProviders(), listAssignments()]);
  const kid = currentKid();
  const usedBy = usedByMap(assignments);
  invalidateLocalAiCache();
  // Known trade-off (security review LOW 6, accepted): the usage status runs the
  // real resolver, which decrypts each assigned key in memory to prove it still
  // opens. The plaintext is discarded here and never reaches the view; a
  // kid-only check would be cheaper but would miss tampered ciphertext.
  const usages = await Promise.all(AI_USAGES.map((u) => usageView(u, assignments.get(u))));
  return {
    secretsKeyConfigured: kid !== null,
    currentKid: kid,
    allowedHosts: describeHostPolicy(loadHostPolicy()),
    providers: rows.map((row) => toProviderView(row, usedBy.get(row.id) ?? [], kid)),
    usages,
  };
}

async function providerViewById(id: string): Promise<AiProviderView | null> {
  const [row, assignments] = await Promise.all([getProvider(id), listAssignments()]);
  if (!row) return null;
  return toProviderView(row, usedByMap(assignments).get(row.id) ?? [], currentKid());
}

/* --------------------------------- audit --------------------------------- */

function safeFields(p: { name: string; type: AiProviderType; endpoint: string; modelId: string; displayAlias: string | null }) {
  return {
    name: p.name,
    type: p.type,
    endpointHost: new URL(p.endpoint).host,
    modelId: p.modelId,
    displayAlias: p.displayAlias,
  };
}

function rowFields(row: ProviderRow) {
  return safeFields({ name: row.name, type: row.provider_type, endpoint: row.endpoint, modelId: row.model_id, displayAlias: row.display_alias });
}

/* ------------------------------- mutations ------------------------------- */

function recordFrom(
  input: ProviderInput,
  endpoint: string,
  sealed: { sealed: string; kid: string },
  hint: string,
  probe: ProbeResult,
): ProviderRecord {
  return {
    name: input.name,
    type: input.type,
    endpoint,
    modelId: input.modelId,
    displayAlias: input.displayAlias,
    keyCiphertext: sealed.sealed,
    keyHint: hint,
    keyKid: sealed.kid,
    capabilities: {
      supportsTools: probe.supportsTools,
      supportsStreaming: probe.supportsStreaming,
      tokenParam: probe.tokenParam,
      toolReasoningEffort: probe.toolReasoningEffort,
    },
    // Callers pass a message already redacted against the plaintext key.
    test: { ok: probe.ok, message: probe.message, latencyMs: probe.latencyMs },
  };
}

export async function createProvider(
  input: ProviderInput,
  actor: AuditActor,
): Promise<Outcome<{ provider: AiProviderView; test: ProbeResultView }>> {
  if (!hasSecretsKey()) return { status: 503, error: SECRETS_KEY_MISSING };
  const endpoint = checkEndpoint(input.type, input.endpoint);
  if (!endpoint.ok) return { status: 400, error: endpoint.reason };
  if (!input.apiKey) return { status: 400, error: 'Enter the API key.' };
  if (await providerNameTaken(input.name, null)) return { status: 409, error: DUPLICATE_NAME };

  const blocked = await probeQuotaBlocked(actor);
  if (blocked) return blocked;
  const probe = await probeProvider({ type: input.type, endpoint: endpoint.endpoint, apiKey: input.apiKey, model: input.modelId });
  const test = toProbeView({ ...probe, message: safeProviderMessage(probe.message, input.apiKey) });
  if (!probe.ok) return { status: 422, error: `Connection test failed: ${test.message}`, data: { test } };

  const id = randomUUID();
  const sealed = sealSecret(input.apiKey, providerKeyAad(id, endpoint.endpoint));
  const record = recordFrom(input, endpoint.endpoint, sealed, keyHint(input.apiKey), { ...probe, message: test.message });
  try {
    await insertProvider({ ...record, id }, actor.email);
  } catch (err) {
    if (err instanceof DuplicateProviderNameError) return { status: 409, error: DUPLICATE_NAME };
    throw err;
  }
  invalidateLocalAiCache();
  await logActionAudit(actor, {
    action: 'CREATE',
    module: 'settings',
    recordTable: 'fc_ai_providers',
    recordId: id,
    newValue: JSON.stringify(safeFields({ ...input, endpoint: endpoint.endpoint })),
    summary: `Added AI provider "${input.name}" (${input.type}, ${input.modelId})`,
  });
  const provider = await providerViewById(id);
  if (!provider) return { status: 404, error: NOT_FOUND };
  return { status: 201, data: { provider, test } };
}

type KeyResolution = { ok: true; apiKey: string; replaced: boolean } | { ok: false; error: string };

function resolveEditKey(existing: ProviderRow, input: ProviderInput, endpoint: string): KeyResolution {
  if (input.apiKey) return { ok: true, apiKey: input.apiKey, replaced: true };
  if (endpoint !== existing.endpoint || input.type !== existing.provider_type) {
    return { ok: false, error: ENDPOINT_CHANGED_NEEDS_KEY };
  }
  try {
    return { ok: true, apiKey: openSecret(existing.key_ciphertext, providerKeyAad(existing.id, existing.endpoint)), replaced: false };
  } catch {
    return { ok: false, error: `The ${UNDECRYPTABLE_MESSAGE}.` };
  }
}

function changedFields(existing: ProviderRow, input: ProviderInput, endpoint: string): Record<string, unknown> {
  const before = rowFields(existing);
  const after = safeFields({ ...input, endpoint });
  const changed: Record<string, unknown> = {};
  for (const key of Object.keys(after) as (keyof typeof after)[]) {
    if (before[key] !== after[key]) changed[key] = after[key];
  }
  return changed;
}

export async function updateProviderById(
  id: string,
  input: ProviderInput & { expectedRowVersion: string },
  actor: AuditActor,
): Promise<Outcome<{ provider: AiProviderView; test: ProbeResultView }>> {
  if (!hasSecretsKey()) return { status: 503, error: SECRETS_KEY_MISSING };
  const existing = await getProvider(id);
  if (!existing) return { status: 404, error: NOT_FOUND };
  const endpoint = checkEndpoint(input.type, input.endpoint);
  if (!endpoint.ok) return { status: 400, error: endpoint.reason };
  const key = resolveEditKey(existing, input, endpoint.endpoint);
  if (!key.ok) return { status: 400, error: key.error };
  if (await providerNameTaken(input.name, id)) return { status: 409, error: DUPLICATE_NAME };

  const blocked = await probeQuotaBlocked(actor);
  if (blocked) return blocked;
  const probe = await probeProvider({ type: input.type, endpoint: endpoint.endpoint, apiKey: key.apiKey, model: input.modelId });
  const test = toProbeView({ ...probe, message: safeProviderMessage(probe.message, key.apiKey) });
  if (!probe.ok) return { status: 422, error: `Connection test failed: ${test.message}`, data: { test } };

  // Fast path; the authoritative check is inside the UPDATE (see updateProvider).
  const assignments = await listAssignments();
  if (assignments.get('ops_assistant') === id && !probe.supportsTools) {
    return { status: 409, error: OPS_NEEDS_TOOLS, data: { test } };
  }

  // Always re-seal: a fresh IV, and rows sealed with a retired key move to the current one.
  const sealed = sealSecret(key.apiKey, providerKeyAad(id, endpoint.endpoint));
  const hint = key.replaced ? keyHint(key.apiKey) : existing.key_hint;
  const record = recordFrom(input, endpoint.endpoint, sealed, hint, { ...probe, message: test.message });
  let outcome: UpdateOutcome;
  try {
    outcome = await updateProvider(id, Buffer.from(input.expectedRowVersion, 'base64'), record, actor.email);
  } catch (err) {
    if (err instanceof DuplicateProviderNameError) return { status: 409, error: DUPLICATE_NAME };
    throw err;
  }
  if (outcome === 'conflict') return { status: 409, error: ROW_VERSION_CONFLICT, data: { test } };
  if (outcome === 'ops-needs-tools') return { status: 409, error: OPS_NEEDS_TOOLS, data: { test } };
  if (outcome === 'missing') return { status: 404, error: NOT_FOUND };

  invalidateLocalAiCache();
  await logActionAudit(actor, {
    action: 'UPDATE',
    module: 'settings',
    recordTable: 'fc_ai_providers',
    recordId: id,
    oldValue: JSON.stringify(rowFields(existing)),
    newValue: JSON.stringify({ ...changedFields(existing, input, endpoint.endpoint), keyReplaced: key.replaced }),
    summary: `Updated AI provider "${input.name}"${key.replaced ? '; API key replaced' : ''}`,
  });
  const provider = await providerViewById(id);
  if (!provider) return { status: 404, error: NOT_FOUND };
  return { status: 200, data: { provider, test } };
}

export async function retestProvider(id: string, actor: AuditActor): Promise<Outcome<{ test: ProbeResultView }>> {
  const existing = await getProvider(id);
  if (!existing) return { status: 404, error: NOT_FOUND };
  const endpoint = checkEndpoint(existing.provider_type, existing.endpoint);
  if (!endpoint.ok || endpoint.endpoint !== existing.endpoint) {
    return { status: 400, error: endpoint.ok ? 'Stored endpoint is not in normal form; edit and save the provider.' : endpoint.reason };
  }
  let apiKey: string;
  try {
    apiKey = openSecret(existing.key_ciphertext, providerKeyAad(existing.id, existing.endpoint));
  } catch {
    return { status: 400, error: `The ${UNDECRYPTABLE_MESSAGE}.` };
  }

  const blocked = await probeQuotaBlocked(actor);
  if (blocked) return blocked;
  const probe = await probeProvider({ type: existing.provider_type, endpoint: existing.endpoint, apiKey, model: existing.model_id });
  const test = toProbeView({ ...probe, message: safeProviderMessage(probe.message, apiKey) });
  const assignments = await listAssignments();
  const opsLostTools = assignments.get('ops_assistant') === id && probe.ok && !probe.supportsTools;
  const recorded = await recordTest(
    id,
    existing.row_ver,
    { ok: probe.ok, message: test.message, latencyMs: probe.latencyMs },
    { supportsTools: probe.supportsTools, supportsStreaming: probe.supportsStreaming, tokenParam: probe.tokenParam, toolReasoningEffort: probe.toolReasoningEffort },
    opsLostTools,
    actor.email,
  );
  if (recorded === 'missing') return { status: 404, error: NOT_FOUND };
  if (recorded === 'conflict') return { status: 409, error: ROW_VERSION_CONFLICT, data: { test } };
  invalidateLocalAiCache();
  await logActionAudit(actor, {
    action: 'UPDATE',
    module: 'settings',
    recordTable: 'fc_ai_providers',
    recordId: id,
    fieldName: 'last_test',
    newValue: JSON.stringify({ ok: probe.ok, supportsTools: probe.supportsTools, supportsStreaming: probe.supportsStreaming }),
    summary: `Tested "${existing.name}": ${test.message}`,
  });
  if (opsLostTools) {
    return {
      status: 409,
      error: 'The test passed but the model did not call the test tool. It stays assigned to the Operations Assistant with its stored tool setting; check the model before relying on it.',
      data: { test },
    };
  }
  return { status: 200, data: { test } };
}

export async function deleteProvider(id: string, actor: AuditActor): Promise<Outcome<{ id: string }>> {
  const existing = await getProvider(id);
  if (!existing) return { status: 404, error: NOT_FOUND };
  const outcome = await deleteProviderIfUnassigned(id);
  if (outcome === 'missing') return { status: 404, error: NOT_FOUND };
  if (outcome === 'assigned') {
    return { status: 409, error: `"${existing.name}" is assigned to a chat. Reassign it first.` };
  }
  invalidateLocalAiCache();
  await logActionAudit(actor, {
    action: 'DELETE',
    module: 'settings',
    recordTable: 'fc_ai_providers',
    recordId: id,
    oldValue: JSON.stringify({ name: existing.name, type: existing.provider_type, modelId: existing.model_id }),
    summary: `Deleted AI provider "${existing.name}"`,
  });
  return { status: 200, data: { id } };
}

async function providerName(id: string | undefined): Promise<string | null> {
  if (!id) return null;
  return (await getProvider(id))?.name ?? null;
}

export async function assignUsage(
  usage: AiUsage,
  providerId: string | null,
  actor: AuditActor,
): Promise<Outcome<AiProvidersAdminView>> {
  const meta = USAGE_META[usage];
  const before = await listAssignments();
  const previousId = before.get(usage);
  let newName: string | null = null;
  if (providerId) {
    const target = await getProvider(providerId);
    if (!target) return { status: 404, error: NOT_FOUND };
    newName = target.name;
    if (target.last_test_ok !== true) {
      return { status: 409, error: `"${target.name}" has not passed its last connection test. Retest it first.` };
    }
    if (meta.requiresTools && !target.supports_tools) {
      return { status: 409, error: `"${target.name}" does not support tool calling, which the ${meta.label} needs.` };
    }
  }
  const outcome = await setAssignment(usage, providerId, actor.email, meta.requiresTools);
  if (outcome === 'missing') return { status: 404, error: NOT_FOUND };
  if (outcome === 'ineligible') return { status: 409, error: 'That provider is not eligible for this chat (failed test or no tool calling).' };

  invalidateLocalAiCache();
  const previousName = await providerName(previousId);
  await logActionAudit(actor, {
    action: 'UPDATE',
    module: 'settings',
    recordTable: 'fc_ai_provider_assignments',
    recordId: usage,
    oldValue: JSON.stringify({ providerId: previousId ?? null, providerName: previousName }),
    newValue: JSON.stringify({ providerId, providerName: newName }),
    summary: providerId ? `${meta.label} now uses "${newName}"` : `${meta.label} set back to environment settings`,
  });
  return { status: 200, data: await getAdminView() };
}
