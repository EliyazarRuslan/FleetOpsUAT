/**
 * Resolves which provider serves a usage for one call.
 *
 * - An admin assignment wins. If it cannot be used (host no longer approved,
 *   key cannot be decrypted, tools required but missing) the result is an
 *   `assignment-error` — it NEVER falls back to env or another provider.
 * - With no assignment, the env keys are the fallback (Anthropic > OpenAI).
 *
 * Cache: assignments (ciphertext only, never plaintext) are kept on
 * globalThis for this process. A call re-checks the DB version stamp at
 * most every 5 s and reloads on a version change or after a 60 s hard TTL,
 * so cross-process staleness (PM2 web + IIS) is ≤ 5 s. Decryption happens
 * per call.
 */
import { checkEndpoint } from './hostPolicy';
import { loadAssignedRows, readConfigVersion, type AssignedRow } from './providerRepo';
import { openSecret, providerKeyAad, UNDECRYPTABLE_MESSAGE } from './secretBox';
import { DEFAULT_ENDPOINT, USAGE_META, type AiTarget, type AiUsage } from './types';

export const VERSION_CHECK_MS = 5_000;
export const HARD_TTL_MS = 60_000;

const ENV_ANTHROPIC_MODEL = 'claude-sonnet-5';
const ENV_OPENAI_MODEL = 'gpt-4o-mini';

export type ResolveResult =
  | { kind: 'ok'; target: AiTarget }
  | { kind: 'unconfigured' }
  | {
      kind: 'assignment-error';
      providerName: string | null;
      /** Safe for chat users: no host names, env var names or key details. */
      problem: string;
      /** Admin/log detail (host, env var). Never shown to chat users. */
      detail: string;
    };

export const USER_PROBLEM = {
  host: "the configured AI provider's endpoint is not approved.",
  tools: 'the model does not support tool calling, which the Operations Assistant needs.',
  key: "the configured AI provider's saved key cannot be used.",
  db: 'AI settings are temporarily unavailable; try again shortly.',
} as const;

function assignmentError(providerName: string | null, problem: string, detail: string): ResolveResult {
  console.warn(`[ai] assignment for "${providerName ?? 'unknown'}" unusable: ${detail}`);
  return { kind: 'assignment-error', providerName, problem, detail };
}

interface AiCache {
  /** True once any load succeeded; never reset, so a known assignment survives invalidation. */
  everLoaded: boolean;
  version: bigint;
  checkedAt: number;
  loadedAt: number;
  rows: AssignedRow[];
  inflight: Promise<AssignedRow[]> | null;
  warnedDbFallback: boolean;
}

const globalForAi = globalThis as unknown as { __fleetopsAiCache?: AiCache };

function cache(): AiCache {
  if (!globalForAi.__fleetopsAiCache) {
    globalForAi.__fleetopsAiCache = {
      everLoaded: false,
      version: BigInt(0),
      checkedAt: 0,
      loadedAt: 0,
      rows: [],
      inflight: null,
      warnedDbFallback: false,
    };
  }
  return globalForAi.__fleetopsAiCache;
}

/** Same-process fast path after admin writes; other processes catch up via the version stamp. */
export function invalidateLocalAiCache(): void {
  const c = cache();
  // Keep `rows`: if the forced reload fails, the last known assignment must
  // still block a silent env fallback.
  c.checkedAt = 0;
  c.loadedAt = 0;
}

/** Dynamic lookup so Next never inlines a build-time value (see chatLlm.ts history). */
function envKey(name: 'ANTHROPIC_API_KEY' | 'OPENAI_API_KEY'): string {
  return (process.env[name] ?? '').trim();
}

/** Today's env behaviour: Anthropic preferred, then OpenAI; null when neither key is set. */
export function envTarget(usage: AiUsage): AiTarget | null {
  void usage;
  const anthropicKey = envKey('ANTHROPIC_API_KEY');
  if (anthropicKey) {
    return {
      source: 'env', providerId: null, providerName: 'Anthropic (environment)', type: 'anthropic',
      endpoint: DEFAULT_ENDPOINT.anthropic as string, model: ENV_ANTHROPIC_MODEL, displayAlias: null,
      apiKey: anthropicKey, supportsTools: true, supportsStreaming: true, tokenParam: 'max_tokens', toolReasoningEffort: null,
    };
  }
  const openaiKey = envKey('OPENAI_API_KEY');
  if (openaiKey) {
    return {
      source: 'env', providerId: null, providerName: 'OpenAI (environment)', type: 'openai',
      endpoint: DEFAULT_ENDPOINT.openai as string, model: ENV_OPENAI_MODEL, displayAlias: null,
      apiKey: openaiKey, supportsTools: true, supportsStreaming: true, tokenParam: 'max_tokens', toolReasoningEffort: null,
    };
  }
  return null;
}

async function refresh(c: AiCache): Promise<AssignedRow[]> {
  const now = Date.now();
  if (c.everLoaded && now - c.loadedAt < HARD_TTL_MS) {
    const version = await readConfigVersion();
    if (version === c.version) {
      c.checkedAt = Date.now();
      return c.rows;
    }
  }
  const { version, rows } = await loadAssignedRows();
  const at = Date.now();
  c.version = version;
  c.rows = rows;
  c.everLoaded = true;
  c.checkedAt = at;
  c.loadedAt = at;
  return rows;
}

/** Returns assigned rows, sharing one in-flight load. A failed load leaves the cache untouched. */
async function assignedRows(): Promise<AssignedRow[]> {
  const c = cache();
  const now = Date.now();
  if (c.everLoaded && now - c.checkedAt < VERSION_CHECK_MS && now - c.loadedAt < HARD_TTL_MS) return c.rows;
  if (!c.inflight) {
    c.inflight = refresh(c).finally(() => {
      c.inflight = null;
    });
  }
  return c.inflight;
}

function resolveRow(usage: AiUsage, row: AssignedRow): ResolveResult {
  const name = row.name;
  const host = checkEndpoint(row.provider_type, row.endpoint);
  if (!host.ok || host.endpoint !== row.endpoint) {
    const detail = host.ok ? 'stored endpoint is not in normal form; edit and save the provider.' : host.reason;
    return assignmentError(name, USER_PROBLEM.host, detail);
  }
  if (USAGE_META[usage].requiresTools && !row.supports_tools) {
    return assignmentError(name, USER_PROBLEM.tools, USER_PROBLEM.tools);
  }
  let apiKey: string;
  try {
    apiKey = openSecret(row.key_ciphertext, providerKeyAad(row.id, row.endpoint));
  } catch {
    // openSecret only throws SecretsKeyError, whose text never holds key material.
    return assignmentError(name, USER_PROBLEM.key, `${UNDECRYPTABLE_MESSAGE}.`);
  }
  return {
    kind: 'ok',
    target: {
      source: 'admin',
      providerId: row.id,
      providerName: name,
      type: row.provider_type,
      endpoint: row.endpoint,
      model: row.model_id,
      displayAlias: row.display_alias,
      apiKey,
      supportsTools: row.supports_tools,
      supportsStreaming: row.supports_streaming,
      tokenParam: row.token_param,
      toolReasoningEffort: row.tool_reasoning_effort,
    },
  };
}

function fromEnv(usage: AiUsage): ResolveResult {
  const target = envTarget(usage);
  return target ? { kind: 'ok', target } : { kind: 'unconfigured' };
}

export async function resolveAiTarget(usage: AiUsage): Promise<ResolveResult> {
  const c = cache();
  let rows: AssignedRow[];
  try {
    rows = await assignedRows();
  } catch (err) {
    // A known explicit assignment must not silently become env.
    const known = c.everLoaded ? c.rows.find((r) => r.usage === usage) : undefined;
    if (known) {
      console.error('[ai] AI settings unavailable; refusing env fallback for an assigned usage:', err instanceof Error ? err.name : 'error');
      return {
        kind: 'assignment-error',
        providerName: known.name,
        problem: USER_PROBLEM.db,
        detail: 'AI provider settings could not be read from the database.',
      };
    }
    if (!c.warnedDbFallback) {
      c.warnedDbFallback = true;
      console.warn('[ai] AI provider settings unreadable; using environment keys:', err instanceof Error ? err.message : String(err));
    }
    return fromEnv(usage);
  }
  const row = rows.find((r) => r.usage === usage);
  return row ? resolveRow(usage, row) : fromEnv(usage);
}
