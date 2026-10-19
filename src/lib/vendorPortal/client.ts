// Browser client for /api/vendor/* (plan M3 Task 3.1). Cookie session, so every
// call is same-origin with JSON headers; mutations carry an Idempotency-Key when
// the caller provides one. Response bodies are never logged.

export type VendorMethod = 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface SendOptions {
  idempotencyKey?: string;
  signal?: AbortSignal;
}

/** Typed failure from a vendor API call — `message` is the server's own wording. */
export class VendorApiError extends Error {
  readonly status: number;
  readonly problems?: string[];
  readonly retryAfterSeconds?: number;

  constructor(
    status: number,
    message: string,
    extra: { problems?: string[]; retryAfterSeconds?: number } = {},
  ) {
    super(message);
    this.name = 'VendorApiError';
    this.status = status;
    this.problems = extra.problems;
    this.retryAfterSeconds = extra.retryAfterSeconds;
  }
}

const FALLBACK_MESSAGE = 'Something went wrong. Try again.';
const NETWORK_MESSAGE = 'Could not reach the server. Check your connection and try again.';

export function newIdempotencyKey(): string {
  return crypto.randomUUID();
}

/** Retry-After is either delta-seconds or an HTTP date (RFC 9110 §10.2.3). */
export function parseRetryAfter(value: string | null, now: number = Date.now()): number | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
  const at = Date.parse(trimmed);
  if (Number.isNaN(at)) return undefined;
  return Math.max(0, Math.ceil((at - now) / 1000));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function problemsOf(body: Record<string, unknown>): string[] | undefined {
  const raw = body.problems;
  if (!Array.isArray(raw)) return undefined;
  const list = raw.filter((p): p is string => typeof p === 'string');
  return list.length > 0 ? list : undefined;
}

async function toError(res: Response): Promise<VendorApiError> {
  const body: unknown = await res.json().catch(() => null);
  const message = isRecord(body) && typeof body.error === 'string' && body.error ? body.error : FALLBACK_MESSAGE;
  return new VendorApiError(res.status, message, {
    problems: isRecord(body) ? problemsOf(body) : undefined,
    retryAfterSeconds: parseRetryAfter(res.headers.get('Retry-After')),
  });
}

/** Unwraps the `{ success, data }` envelope; bodies without `data` are returned as-is. */
function unwrap<T>(body: unknown): T {
  if (isRecord(body) && 'data' in body) return body.data as T;
  return body as T;
}

async function request<T>(
  method: 'GET' | VendorMethod,
  path: string,
  init: RequestInit,
  read: (body: unknown) => T = unwrap,
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { ...init, method, credentials: 'same-origin', cache: 'no-store' });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new VendorApiError(0, NETWORK_MESSAGE);
  }
  if (!res.ok) throw await toError(res);
  if (res.status === 204) return undefined as T;
  const body: unknown = await res.json().catch(() => null);
  return read(body);
}

export interface VendorPage<T> {
  rows: T[];
  total: number;
}

/** Reads a paged envelope `{ data: T[], meta: { total } }`. */
function readPage<T>(body: unknown): VendorPage<T> {
  const rows = isRecord(body) && Array.isArray(body.data) ? (body.data as T[]) : [];
  const meta = isRecord(body) && isRecord(body.meta) ? body.meta : null;
  const total = meta && typeof meta.total === 'number' ? meta.total : rows.length;
  return { rows, total };
}

export const vendorApi = {
  get<T>(path: string, signal?: AbortSignal): Promise<T> {
    return request<T>('GET', path, { headers: { Accept: 'application/json' }, signal });
  },

  /** A paged list endpoint (`data` rows + `meta.total`). */
  list<T>(path: string, signal?: AbortSignal): Promise<VendorPage<T>> {
    return request('GET', path, { headers: { Accept: 'application/json' }, signal }, readPage<T>);
  },

  send<T>(method: VendorMethod, path: string, body: unknown, opts: SendOptions = {}): Promise<T> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    };
    if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;
    return request<T>(method, path, {
      headers,
      body: JSON.stringify(body ?? {}),
      signal: opts.signal,
    });
  },
};

/** Where an auth failure should send the vendor, or null when it is not an auth failure. */
export function authRedirectFor(error: unknown): '/v/login' | '/v/password' | null {
  if (!(error instanceof VendorApiError)) return null;
  if (error.status === 401) return '/v/login';
  if (error.status === 403 && error.message === 'Password change required') return '/v/password';
  return null;
}
