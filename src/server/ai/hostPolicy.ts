/**
 * Egress policy for AI provider endpoints.
 *
 * FLEETOPS_AI_ALLOWED_HOSTS is a comma list of `host`, `host:port` or
 * `*.suffix` (subdomains only, never the bare suffix). Default when unset:
 * api.openai.com, api.anthropic.com. The policy is checked at save, at test
 * and on every runtime request (providerFetch).
 *
 * Rules: https only (http only for a listed localhost/127.0.0.1 outside
 * production); no userinfo, query or fragment; port 443 unless the entry
 * lists another; IP literals only when listed literally; ≤ 400 characters.
 */
import { isIP } from 'node:net';
import { DEFAULT_ENDPOINT, type AiProviderType } from './types';

export const ALLOWED_HOSTS_ENV = 'FLEETOPS_AI_ALLOWED_HOSTS';
export const DEFAULT_ALLOWED_HOSTS = ['api.openai.com', 'api.anthropic.com'] as const;
const MAX_ENDPOINT_LENGTH = 400;
const LOCAL_HTTP_HOSTS = new Set(['localhost', '127.0.0.1']);

export interface HostPolicyEntry {
  host: string;
  wildcard: boolean;
  /** Listed port; null means the https default (443). */
  port: number | null;
}

export interface HostPolicy {
  entries: HostPolicyEntry[];
}

export type EndpointCheck = { ok: true; endpoint: string } | { ok: false; reason: string };

const HOST_LABEL_RE = /^[a-z0-9-]+(\.[a-z0-9-]+)*$/;

function stripDot(host: string): string {
  return host.endsWith('.') ? host.slice(0, -1) : host;
}

function parseEntry(raw: string): HostPolicyEntry | null {
  let value = raw.trim().toLowerCase();
  if (!value) return null;
  let port: number | null = null;
  let host: string;
  if (value.startsWith('[')) {
    const close = value.indexOf(']');
    if (close < 0) return null;
    host = value.slice(1, close);
    const rest = value.slice(close + 1);
    if (rest) {
      if (!/^:\d{1,5}$/.test(rest)) return null;
      port = Number(rest.slice(1));
    }
    if (isIP(host) !== 6) return null;
    return { host, wildcard: false, port };
  }
  const colon = value.lastIndexOf(':');
  if (colon >= 0) {
    const portText = value.slice(colon + 1);
    if (!/^\d{1,5}$/.test(portText)) return null;
    port = Number(portText);
    value = value.slice(0, colon);
  }
  if (port !== null && (port < 1 || port > 65535)) return null;
  const wildcard = value.startsWith('*.');
  host = stripDot(wildcard ? value.slice(2) : value);
  if (!host || !HOST_LABEL_RE.test(host)) return null;
  if (wildcard && isIP(host)) return null;
  return { host, wildcard, port };
}

export function parseHostList(list: string): HostPolicy {
  const entries: HostPolicyEntry[] = [];
  for (const raw of list.split(',')) {
    if (!raw.trim()) continue;
    const entry = parseEntry(raw);
    if (entry) entries.push(entry);
    else console.warn(`[ai-hosts] ignoring invalid ${ALLOWED_HOSTS_ENV} entry`);
  }
  return { entries };
}

/** Reads the allowlist per call (dynamic env lookup; never inlined at build). */
export function loadHostPolicy(env: NodeJS.ProcessEnv = process.env): HostPolicy {
  const raw = (env[ALLOWED_HOSTS_ENV] ?? '').trim();
  return parseHostList(raw || DEFAULT_ALLOWED_HOSTS.join(','));
}

/** Host strings for display (Settings helper text). */
export function describeHostPolicy(policy: HostPolicy): string[] {
  return policy.entries.map((e) => {
    const host = e.host.includes(':') ? `[${e.host}]` : e.host;
    return `${e.wildcard ? '*.' : ''}${host}${e.port !== null ? `:${e.port}` : ''}`;
  });
}

function urlHost(url: URL): string {
  const host = stripDot(url.hostname.toLowerCase());
  return host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
}

function protocolAllowed(url: URL, host: string): boolean {
  if (url.protocol === 'https:') return true;
  return (
    url.protocol === 'http:' &&
    LOCAL_HTTP_HOSTS.has(host) &&
    process.env['NODE_ENV'] !== 'production'
  );
}

function urlPort(url: URL): number {
  if (url.port) return Number(url.port);
  return url.protocol === 'http:' ? 80 : 443;
}

/** True when a request URL may carry provider credentials. */
export function isUrlAllowed(url: URL, policy: HostPolicy): boolean {
  if (url.username || url.password) return false;
  const host = urlHost(url);
  if (!protocolAllowed(url, host)) return false;
  const port = urlPort(url);
  const literal = isIP(host) !== 0;
  return policy.entries.some((entry) => {
    if ((entry.port ?? 443) !== port) return false;
    if (entry.wildcard) return !literal && host.endsWith(`.${entry.host}`);
    return entry.host === host;
  });
}

/** Syntax check and normalisation only; does not consult the allowlist. */
export function normaliseEndpoint(type: AiProviderType, raw: string | null | undefined): EndpointCheck {
  const value = (raw ?? '').trim();
  if (!value) {
    const fallback = DEFAULT_ENDPOINT[type];
    return fallback
      ? { ok: true, endpoint: fallback }
      : { ok: false, reason: 'An endpoint URL is required for OpenAI-compatible providers.' };
  }
  if (value.length > MAX_ENDPOINT_LENGTH) return { ok: false, reason: 'Endpoint URL is too long.' };
  // Reject the characters behind userinfo and parser-confusion tricks outright.
  if (/[\s\\@]/.test(value)) return { ok: false, reason: 'Endpoint URL must not contain spaces, "\\" or "@".' };
  if (value.includes('?') || value.includes('#')) {
    return { ok: false, reason: 'Endpoint URL must not contain a query string or fragment.' };
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, reason: 'Endpoint is not a valid URL.' };
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return { ok: false, reason: 'Endpoint must use https.' };
  }
  if (url.username || url.password) return { ok: false, reason: 'Endpoint URL must not contain credentials.' };
  const path = url.pathname.replace(/\/+$/, '');
  const endpoint = `${url.protocol}//${url.host}${path}`;
  if (endpoint.length > MAX_ENDPOINT_LENGTH) return { ok: false, reason: 'Endpoint URL is too long.' };
  return { ok: true, endpoint };
}

/** Normalises the endpoint and checks it against the allowlist. */
export function checkEndpoint(
  type: AiProviderType,
  raw: string | null | undefined,
  policy: HostPolicy = loadHostPolicy(),
): EndpointCheck {
  const normal = normaliseEndpoint(type, raw);
  if (!normal.ok) return normal;
  const url = new URL(normal.endpoint);
  const host = urlHost(url);
  if (!protocolAllowed(url, host)) return { ok: false, reason: 'Endpoint must use https.' };
  if (!isUrlAllowed(url, policy)) {
    return {
      ok: false,
      reason: `${url.host} is not an approved AI host. Add it to ${ALLOWED_HOSTS_ENV}.`,
    };
  }
  return normal;
}
