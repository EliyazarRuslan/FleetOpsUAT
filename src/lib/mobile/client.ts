/**
 * Mobile-web API client.
 *
 * Talks to the same `/api/mobile/*` endpoints the native Android app uses.
 * Auth is a 30-day mobile JWT carried in the `Authorization: Bearer` header
 * (NOT a cookie). The token is persisted in localStorage so a refresh keeps
 * the session.
 */

import { clearMirroredToken, mirrorToken } from './sessionMirror';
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
  // Mirror into IndexedDB so a service worker (no localStorage access) can
  // attach the bearer token when it replays the queue via Background Sync.
  window.dispatchEvent(new Event('fleetops-mobile-session'));
  void mirrorToken(token).catch((error) => console.error('[auth] failed to mirror token', error));
}

export function clearMobileToken(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore
  }
  window.dispatchEvent(new Event('fleetops-mobile-session'));
  void clearMirroredToken().catch((error) => console.error('[auth] failed to clear mirrored token', error));
}

/** Thrown on a non-2xx / `success:false` API response. */
export class MobileApiError extends Error {
  readonly status: number;
  /** Machine-readable `code` from the error envelope (e.g. SECTION_LOCKED, MILEAGE_BELOW_SERVICE), when the server sent one. */
  readonly code?: string;
  /** ID_CONFLICT: the id the server already holds the record under (e.g. a vehicle condition). */
  readonly existingId?: string;
  /** The parsed JSON error body, when the server sent one — for codes that carry details (e.g. MILEAGE_BELOW_SERVICE's floor). */
  readonly body?: unknown;
  constructor(message: string, status: number, code?: string, existingId?: string, body?: unknown) {
    super(message);
    this.name = 'MobileApiError';
    this.status = status;
    if (code !== undefined) this.code = code;
    if (existingId !== undefined) this.existingId = existingId;
    if (body != null) this.body = body;
  }
}

/** The envelope's `code` when it is a string. */
function envelopeCode(body: unknown): string | undefined {
  const code = (body as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : undefined;
}

/** The envelope's `existingId` when it is a string. */
function envelopeExistingId(body: unknown): string | undefined {
  const id = (body as { existingId?: unknown } | null)?.existingId;
  return typeof id === 'string' && id ? id : undefined;
}

/** Default timeout for JSON reads (GET). */
export const DEFAULT_READ_TIMEOUT_MS = 20_000;
/**
 * Default timeout for JSON writes. Deliberately ABOVE the server's SQL
 * `requestTimeout` (30 s, src/lib/db.ts) so a write the server is still
 * committing is not abandoned client-side and then replayed.
 */
export const DEFAULT_WRITE_TIMEOUT_MS = 45_000;

/**
 * Thrown when `fetch` itself rejects — DNS, connection reset, no route. This
 * is the ONLY TypeError we treat as "offline"; TypeErrors from elsewhere
 * (e.g. a circular JSON body) stay ordinary bugs.
 */
export class MobileNetworkError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'MobileNetworkError';
  }
}

/**
 * True when a failure means "no usable network": the fetch itself failed
 * ({@link MobileNetworkError}) or our own timeout fired (`TimeoutError`).
 * A caller-initiated abort (`AbortError`, e.g. React Query cancelling) and
 * HTTP errors are NOT offline — the server was reached, or nobody was waiting.
 */
export function isOfflineError(err: unknown): boolean {
  if (err instanceof MobileNetworkError) return true;
  return err instanceof DOMException && err.name === 'TimeoutError';
}

interface TimedSignal {
  signal: AbortSignal | undefined;
  /** Cancel the pending timer once the request settles. */
  clear: () => void;
}

/**
 * Composes the caller's signal with a timeout. Built on AbortController +
 * setTimeout rather than `AbortSignal.timeout`/`AbortSignal.any` so it works
 * on every engine the field phones run and can be driven by fake timers in
 * tests. `timeoutMs` of `undefined`/`0`/negative disables the timeout.
 * The timeout is PER ATTEMPT: React Query's `retry: 1` means a dead link
 * surfaces after roughly two timeouts.
 */
function withTimeout(signal: AbortSignal | undefined, timeoutMs: number | undefined): TimedSignal {
  if (timeoutMs == null || !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return { signal, clear: () => undefined };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new DOMException('Request timed out', 'TimeoutError'));
  }, timeoutMs);

  const onCallerAbort = () => {
    clearTimeout(timer);
    controller.abort(signal?.reason);
  };
  const clear = () => {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onCallerAbort);
  };

  if (signal) {
    if (signal.aborted) {
      clear();
      controller.abort(signal.reason);
    } else {
      signal.addEventListener('abort', onCallerAbort, { once: true });
    }
  }
  return { signal: controller.signal, clear };
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** FormData for multipart (photo) uploads — sent as-is, no JSON header. */
  formData?: FormData;
  signal?: AbortSignal;
  /**
   * Abort after this many ms with a `TimeoutError`. Defaults: 20 s for GET,
   * 45 s for other JSON methods, none for multipart. `0` disables.
   */
  timeoutMs?: number;
}

/**
 * Core fetch wrapper. Attaches the bearer token, unwraps the ApiEnvelope, and
 * throws MobileApiError on failure (401 included — callers can detect it and
 * route to login). Network failures surface as `MobileNetworkError`, timeouts
 * as a `TimeoutError` DOMException — see `isOfflineError`.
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

  // Evaluated before the try block: a serialisation TypeError (e.g. a
  // circular body) is a programming bug, not a network failure, and must
  // not be wrapped as MobileNetworkError.
  const payload = formData ?? (body !== undefined ? JSON.stringify(body) : undefined);

  const defaultTimeout = formData
    ? undefined
    : method === 'GET'
      ? DEFAULT_READ_TIMEOUT_MS
      : DEFAULT_WRITE_TIMEOUT_MS;
  const timed = withTimeout(signal, timeoutMs ?? defaultTimeout);

  // The whole request lives under one timer: an abort mid-body-read must
  // still surface as TimeoutError, so the timer is only cleared once the
  // response (headers AND body) has been fully handled, not right after
  // fetch() resolves its headers.
  try {
    let res: Response;
    try {
      res = await fetch(path, {
        method,
        headers,
        body: payload,
        signal: timed.signal,
      });
    } catch (err) {
      // Only a rejection from fetch itself means the network is gone.
      if (err instanceof TypeError) throw new MobileNetworkError(err.message, { cause: err });
      throw err;
    }

    if (!res.ok) {
      let errBody: ApiEnvelope<T> | null = null;
      try {
        errBody = (await res.json()) as ApiEnvelope<T>;
      } catch (err) {
        if (isOfflineError(err) || (err instanceof DOMException && err.name === 'AbortError')) throw err;
        errBody = null;
      }
      throw new MobileApiError(errBody?.error || `Request failed (HTTP ${res.status})`, res.status, envelopeCode(errBody), envelopeExistingId(errBody), errBody);
    }

    let json: ApiEnvelope<T> | null = null;
    try {
      json = (await res.json()) as ApiEnvelope<T>;
    } catch (err) {
      if (isOfflineError(err) || (err instanceof DOMException && err.name === 'AbortError')) throw err;
      json = null;
    }

    if (!json || json.success === false) {
      const message = json?.error || `Request failed (HTTP ${res.status})`;
      throw new MobileApiError(message, res.status, envelopeCode(json), envelopeExistingId(json));
    }

    return json.data as T;
  } finally {
    timed.clear();
  }
}

/**
 * UUID generator safe for insecure contexts (http:// over a LAN IP), where
 * `crypto.randomUUID` is undefined. Falls back to `getRandomValues` (available
 * on http), then to a time+random string as a last resort.
 *
 * The ids this mints are not just local keys: they travel to the server as
 * `clientPhotoId` / `clientReportId` / `clientClaimId`, where they become
 * dedupe keys and (for photos) part of a storage filename. A collision is
 * therefore a cross-device collision, so even the last-resort branch draws
 * two independent 32-bit random segments (~64 bits) alongside the timestamp,
 * rather than the single ~30-bit draw it used to.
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
  const seg = () => Math.floor(Math.random() * 0x100000000).toString(36);
  return `id-${Date.now().toString(36)}-${seg()}-${seg()}`;
}

export const mobileApi = {
  get: <T>(path: string, signal?: AbortSignal) => mobileRequest<T>(path, { signal }),
  post: <T>(path: string, body?: unknown) => mobileRequest<T>(path, { method: 'POST', body }),
  put: <T>(path: string, body?: unknown) => mobileRequest<T>(path, { method: 'PUT', body }),
  upload: <T>(path: string, formData: FormData) =>
    mobileRequest<T>(path, { method: 'POST', formData }),
  del: <T>(path: string, body?: unknown) => mobileRequest<T>(path, { method: 'DELETE', body }),
};
