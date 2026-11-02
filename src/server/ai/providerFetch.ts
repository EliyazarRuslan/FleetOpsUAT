/**
 * The only fetch provider SDKs get. Every request re-checks the host against
 * the allowlist and forces `redirect: 'error'`, so a 3xx can never carry the
 * Authorization / x-api-key header to another host.
 */
import { isUrlAllowed, ALLOWED_HOSTS_ENV, type HostPolicy } from './hostPolicy';

export class ProviderEgressError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProviderEgressError';
  }
}

export const REDIRECT_MESSAGE =
  'Provider endpoint answered with a redirect; FleetOps does not follow redirects with credentials. Use the final URL.';

export interface ProviderFetchOptions {
  policy: HostPolicy;
  timeoutMs: number;
  signal?: AbortSignal;
}

function requestUrl(input: string | URL | Request): URL {
  if (typeof input === 'string') return new URL(input);
  if (input instanceof URL) return input;
  return new URL(input.url);
}

function isRedirectFailure(err: unknown): boolean {
  let cur: unknown = err;
  for (let depth = 0; cur && depth < 5; depth++) {
    const msg = cur instanceof Error ? cur.message : String(cur);
    if (/redirect/i.test(msg)) return true;
    cur = cur instanceof Error ? (cur as Error & { cause?: unknown }).cause : undefined;
  }
  return false;
}

export function createProviderFetch(
  opts: ProviderFetchOptions,
  baseFetch: typeof fetch = globalThis.fetch,
): typeof fetch {
  const guarded = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = requestUrl(input);
    if (!isUrlAllowed(url, opts.policy)) {
      throw new ProviderEgressError(
        `${url.host} is not an approved AI host. Add it to ${ALLOWED_HOSTS_ENV}.`,
      );
    }
    const signals = [AbortSignal.timeout(opts.timeoutMs)];
    if (opts.signal) signals.push(opts.signal);
    if (init?.signal) signals.push(init.signal);
    let response: Response;
    try {
      response = await baseFetch(input, { ...init, redirect: 'error', signal: AbortSignal.any(signals) });
    } catch (err) {
      if (err instanceof Error && err.name !== 'AbortError' && err.name !== 'TimeoutError' && isRedirectFailure(err)) {
        throw new ProviderEgressError(REDIRECT_MESSAGE);
      }
      throw err;
    }
    // Defence in depth: a 3xx must never reach the SDK.
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel().catch(() => undefined);
      throw new ProviderEgressError(REDIRECT_MESSAGE);
    }
    return response;
  };
  return guarded as typeof fetch;
}

/** Walks an error's cause chain (SDKs wrap fetch failures) for an egress error. */
export function findEgressError(err: unknown): ProviderEgressError | null {
  let cur: unknown = err;
  for (let depth = 0; cur && depth < 6; depth++) {
    if (cur instanceof ProviderEgressError) return cur;
    cur = cur instanceof Error ? (cur as Error & { cause?: unknown }).cause : undefined;
  }
  return null;
}
