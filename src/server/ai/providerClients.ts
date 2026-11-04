/**
 * Per-call SDK clients. Every client gets the guarded providerFetch, so the
 * host allowlist and the no-redirect rule apply to runtime and probe traffic
 * alike. Clients are cheap; building one per call avoids stale singletons.
 */
import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import { DEFAULT_ALLOWED_HOSTS, loadHostPolicy, parseHostList, type HostPolicy } from './hostPolicy';
import { createProviderFetch } from './providerFetch';
import type { AiTarget, TokenParam } from './types';

export interface ClientOptions {
  maxRetries?: number;
  timeoutMs?: number;
  /** Test seam / probe budget. */
  fetch?: typeof fetch;
  policy?: HostPolicy;
  signal?: AbortSignal;
}

export const RUNTIME_CLIENT = { maxRetries: 2, timeoutMs: 60_000 } as const;
export const PROBE_CLIENT = { maxRetries: 0, timeoutMs: 30_000 } as const;

/**
 * Env-fallback targets use fixed vendor endpoints (never admin input), so
 * they stay reachable even when the admin allowlist names only other hosts.
 */
function policyFor(t: Pick<AiTarget, 'source'>, override?: HostPolicy): HostPolicy {
  if (override) return override;
  const policy = loadHostPolicy();
  if (t.source !== 'env') return policy;
  return { entries: [...policy.entries, ...parseHostList(DEFAULT_ALLOWED_HOSTS.join(',')).entries] };
}

function guardedFetch(t: Pick<AiTarget, 'source'>, opts: ClientOptions, timeoutMs: number): typeof fetch {
  return createProviderFetch(
    { policy: policyFor(t, opts.policy), timeoutMs, signal: opts.signal },
    opts.fetch ?? globalThis.fetch,
  );
}

export function anthropicClient(t: AiTarget, opts: ClientOptions = {}): Anthropic {
  const timeoutMs = opts.timeoutMs ?? RUNTIME_CLIENT.timeoutMs;
  // Every option the SDK would otherwise read from ambient env is pinned, so
  // only the resolved target's key ever reaches the provider.
  return new Anthropic({
    apiKey: t.apiKey,
    authToken: null,
    baseURL: t.endpoint,
    defaultHeaders: {},
    logLevel: 'warn',
    fetch: guardedFetch(t, opts, timeoutMs),
    maxRetries: opts.maxRetries ?? RUNTIME_CLIENT.maxRetries,
    timeout: timeoutMs,
  });
}

/** openai and openai_compatible. */
export function openaiClient(t: AiTarget, opts: ClientOptions = {}): OpenAI {
  const timeoutMs = opts.timeoutMs ?? RUNTIME_CLIENT.timeoutMs;
  return new OpenAI({
    apiKey: t.apiKey,
    organization: null,
    project: null,
    baseURL: t.endpoint,
    defaultHeaders: {},
    logLevel: 'warn',
    fetch: guardedFetch(t, opts, timeoutMs),
    maxRetries: opts.maxRetries ?? RUNTIME_CLIENT.maxRetries,
    timeout: timeoutMs,
  });
}

export function tokenLimit(
  t: Pick<AiTarget, 'tokenParam'>,
  n: number,
): { max_tokens: number } | { max_completion_tokens: number } {
  return tokenField(t.tokenParam, n);
}

export function tokenField(
  param: TokenParam,
  n: number,
): { max_tokens: number } | { max_completion_tokens: number } {
  return param === 'max_completion_tokens' ? { max_completion_tokens: n } : { max_tokens: n };
}
