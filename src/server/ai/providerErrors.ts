/**
 * Normalises SDK / network failures from either provider SDK into a small,
 * redacted shape. Never returns provider body text unredacted.
 */
import { findEgressError, REDIRECT_MESSAGE } from './providerFetch';
import { safeProviderMessage } from './redact';

export interface ProviderErrorInfo {
  /** HTTP status when the provider answered; null for network/egress failures. */
  status: number | null;
  /** OpenAI-style `error.param`, when present. */
  param: string | null;
  /** Redacted, single-line, ≤ 300 characters. */
  message: string;
  egress: boolean;
  /** The egress refusal was a redirect (not a host-policy rejection). */
  redirect: boolean;
  timeout: boolean;
}

type Loose = Record<string, unknown>;

function asObject(v: unknown): Loose | null {
  return v && typeof v === 'object' ? (v as Loose) : null;
}

function paramOf(err: Loose): string | null {
  if (typeof err.param === 'string') return err.param;
  const body = asObject(err.error);
  if (typeof body?.param === 'string') return body.param;
  const inner = asObject(body?.error);
  return typeof inner?.param === 'string' ? inner.param : null;
}

export function inspectProviderError(err: unknown, apiKey?: string): ProviderErrorInfo {
  const egress = findEgressError(err);
  if (egress) {
    return { status: null, param: null, message: egress.message, egress: true, redirect: egress.message === REDIRECT_MESSAGE, timeout: false };
  }
  const obj = asObject(err) ?? {};
  const name = err instanceof Error ? `${err.name} ${err.constructor?.name ?? ''}` : '';
  const rawMessage = err instanceof Error ? err.message : String(err);
  const timeout = /timeout|timed out/i.test(name) || /timed out/i.test(rawMessage);
  const status = typeof obj.status === 'number' ? obj.status : null;
  let message: string;
  if (timeout) message = 'The provider did not answer in time.';
  else if (status !== null) message = safeProviderMessage(`HTTP ${status}: ${rawMessage.replace(/^\d{3}\s*/, '')}`, apiKey);
  else message = safeProviderMessage(`Could not reach the provider: ${rawMessage}`, apiKey);
  return { status, param: paramOf(obj), message, egress: false, redirect: false, timeout };
}
