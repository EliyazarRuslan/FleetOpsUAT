/**
 * Mobile-web API client.
 *
 * Talks to the same `/api/mobile/*` endpoints the native Android app uses.
 * Auth is a 30-day mobile JWT carried in the `Authorization: Bearer` header
 * (NOT a cookie). The token is persisted in localStorage so a refresh keeps
 * the session.
 */

import type { ApiEnvelope } from './types';

const TOKEN_KEY = 'fleetops_mobile_token';

export function getMobileToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setMobileToken(token: string): void {
  if (typeof window === 'undefined') return;
  try {
    // react-doctor-disable-next-line react-doctor/auth-token-in-web-storage -- deliberate for the offline-first mobile PWA: the JWT must survive standalone-app restarts and be attachable to fetches from the service-worker queue, which HttpOnly cookies can't serve; scope is limited to the /m surface with short-lived tokens
    window.localStorage.setItem(TOKEN_KEY, token);
  } catch {
    // localStorage unavailable (private mode) — session lives in memory only.
  }
}

export function clearMobileToken(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore
  }
}

/** Thrown on a non-2xx / `success:false` API response. */
export class MobileApiError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'MobileApiError';
    this.status = status;
  }
}

/** Default timeout for JSON requests. Multipart uploads get none unless asked. */
const DEFAULT_TIMEOUT_MS = 20_000;

/**
 * True when a failure means "no usable network": the fetch itself failed
 * (`TypeError`) or our own timeout fired (`TimeoutError`). A caller-initiated
 * abort (`AbortError`, e.g. React Query cancelling) and HTTP errors are NOT
 * offline — the server was reached, or nobody was waiting.
 */
export function isOfflineError(err: unknown): boolean {
  if (err instanceof TypeError) return true;
  return typeof DOMException !== 'undefined' && err instanceof DOMException && err.name === 'TimeoutError';
}

/** Combines the caller's signal with a timeout; falls back gracefully on old engines. */
function withTimeout(signal: AbortSignal | undefined, timeoutMs: number | undefined): AbortSignal | undefined {
  if (!timeoutMs || typeof AbortSignal === 'undefined' || typeof AbortSignal.timeout !== 'function') {
    return signal;
  }
  const timeout = AbortSignal.timeout(timeoutMs);
  if (!signal) return timeout;
  return typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, timeout]) : signal;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** FormData for multipart (photo) uploads — sent as-is, no JSON header. */
  formData?: FormData;
  signal?: AbortSignal;
  /**
   * Abort after this many ms with a `TimeoutError`. Defaults to
   * {@link DEFAULT_TIMEOUT_MS} for JSON requests; multipart uploads have no
   * default (videos can legitimately take minutes on cellular).
   */
  timeoutMs?: number;
}

/**
 * Core fetch wrapper. Attaches the bearer token, unwraps the ApiEnvelope, and
 * throws MobileApiError on failure (401 included — callers can detect it and
 * route to login). Network failures surface as `TypeError`, timeouts as a
 * `TimeoutError` DOMException — see `isOfflineError`.
 */
export async function mobileRequest<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const { method = 'GET', body, formData, signal, timeoutMs } = options;
  const token = getMobileToken();

  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined && !formData) headers['Content-Type'] = 'application/json';

  const effectiveTimeout = timeoutMs ?? (formData ? undefined : DEFAULT_TIMEOUT_MS);

  const res = await fetch(path, {
    method,
    headers,
    body: formData ?? (body !== undefined ? JSON.stringify(body) : undefined),
    signal: withTimeout(signal, effectiveTimeout),
  });

  if (!res.ok) {
    let errBody: ApiEnvelope<T> | null = null;
    try {
      errBody = (await res.json()) as ApiEnvelope<T>;
    } catch {
      errBody = null;
    }
    throw new MobileApiError(errBody?.error || `Request failed (HTTP ${res.status})`, res.status);
  }

  let json: ApiEnvelope<T> | null = null;
  try {
    json = (await res.json()) as ApiEnvelope<T>;
  } catch {
    json = null;
  }

  if (!json || json.success === false) {
    const message = json?.error || `Request failed (HTTP ${res.status})`;
    throw new MobileApiError(message, res.status);
  }

  return json.data as T;
}

/**
 * UUID generator safe for insecure contexts (http:// over a LAN IP), where
 * `crypto.randomUUID` is undefined. Falls back to `getRandomValues` (available
 * on http), then to a time+random string as a last resort.
 */
export function genId(): string {
  const c: Crypto | undefined = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  if (c && typeof c.getRandomValues === 'function') {
    const b = new Uint8Array(16);
    c.getRandomValues(b);
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    const h = Array.from(b, (x) => x.toString(16).padStart(2, '0'));
    return `${h.slice(0, 4).join('')}-${h.slice(4, 6).join('')}-${h.slice(6, 8).join('')}-${h.slice(8, 10).join('')}-${h.slice(10, 16).join('')}`;
  }
  return `id-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
}

export const mobileApi = {
  get: <T>(path: string, signal?: AbortSignal) => mobileRequest<T>(path, { signal }),
  post: <T>(path: string, body?: unknown) => mobileRequest<T>(path, { method: 'POST', body }),
  upload: <T>(path: string, formData: FormData) =>
    mobileRequest<T>(path, { method: 'POST', formData }),
  del: <T>(path: string, body?: unknown) => mobileRequest<T>(path, { method: 'DELETE', body }),
};
