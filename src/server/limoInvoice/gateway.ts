// The one call FleetOps makes to Maximo for a Limousine / Chauffeur invoice:
// POST the request to the automation script GB_FLEETOPS_LIMOBILL. The script is
// idempotent on externalRef, so a repeat after a timeout returns the same
// sales order and invoice instead of creating another.
import { z } from 'zod';
import { MX_INVOICE_NO_RE, type MxInvoiceRequest, type MxInvoiceResult } from '@/lib/limoInvoice/types';
import type { LimoInvoiceEndpoint } from './config';

export type GatewayResult =
  | { ok: true; data: MxInvoiceResult }
  | { ok: false; code: string; message: string; retryable: boolean };

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

/** Maximo error codes worth another try; every other code needs a person to fix something. */
const RETRYABLE_MX_CODES: ReadonlySet<string> = new Set(['NUMBER_COLLISION', 'MAXIMO_ERROR']);
const MESSAGE_MAX = 500;

const okSchema = z.object({
  status: z.literal('OK'),
  created: z.boolean(),
  externalRef: z.string(),
  salesOrder: z.string().min(1).max(30),
  agreement: z.string().max(30).nullish(),
  invoice: z.string().regex(MX_INVOICE_NO_RE),
  invoiceStatus: z.string().min(1).max(30),
  preTax: z.number(),
  gstPercent: z.number().nullish(),
  gst: z.number(),
  total: z.number(),
  amountMatches: z.boolean(),
});

const errorSchema = z.object({
  status: z.literal('ERROR'),
  code: z.string().min(1).max(60),
  message: z.string().default(''),
});

/** One line of plain text: Maximo's message is stored, logged and shown as is. */
const oneLine = (text: string): string => text.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/ {2,}/g, ' ').trim();

const failure = (code: string, message: string, retryable: boolean): GatewayResult =>
  ({ ok: false, code, message: oneLine(message).slice(0, MESSAGE_MAX), retryable });

/** The login in every form it could be echoed: the header value, and the password itself. */
function loginSecrets(endpoint: LimoInvoiceEndpoint): string[] {
  const decoded = Buffer.from(endpoint.maxAuth, 'base64').toString('utf8');
  const password = decoded.slice(decoded.indexOf(':') + 1);
  return [endpoint.maxAuth, password].filter((secret) => secret.length >= 4);
}

/**
 * Why the call never got an answer. Node's fetch says only "fetch failed" and
 * keeps the reason on `cause`: the name was not found, the connection was
 * refused or timed out, the certificate was not trusted, or Maximo redirected.
 */
function causeText(error: unknown): string {
  const cause: unknown = error instanceof Error ? error.cause : undefined;
  if (!(cause instanceof Error)) return typeof cause === 'string' ? cause : '';
  const code = 'code' in cause && typeof cause.code === 'string' ? cause.code : '';
  // A refused connection can carry the code alone, with no message.
  if (cause.message === '') return code;
  return code === '' || cause.message.includes(code) ? cause.message : `${code}: ${cause.message}`;
}

/** A transport error's text and its cause, with the login removed should a library ever echo it. */
function describeError(error: unknown, endpoint: LimoInvoiceEndpoint): string {
  const message = error instanceof Error ? error.message : String(error);
  const cause = causeText(error);
  const text = cause === '' ? message : `${message} (${cause})`;
  return loginSecrets(endpoint).reduce((clean, secret) => clean.split(secret).join('***'), text);
}

function readBody(body: unknown, request: MxInvoiceRequest): GatewayResult {
  const failed = errorSchema.safeParse(body);
  if (failed.success) return failure(failed.data.code, failed.data.message, RETRYABLE_MX_CODES.has(failed.data.code));
  const ok = okSchema.safeParse(body);
  if (!ok.success) return failure('BAD_RESPONSE', 'Maximo answered in a form FleetOps does not recognise', true);
  if (ok.data.externalRef !== request.externalRef) return failure('BAD_RESPONSE', 'Maximo answered for a different reference', true);
  const { created, salesOrder, agreement, invoice, invoiceStatus, preTax, gstPercent, gst, total, amountMatches } = ok.data;
  return {
    ok: true,
    data: { created, salesOrder, agreement: agreement ?? null, invoice, invoiceStatus, preTax, gstPercent: gstPercent ?? null, gst, total, amountMatches },
  };
}

export async function sendToMaximo(request: MxInvoiceRequest, endpoint: LimoInvoiceEndpoint, fetchImpl: FetchLike = fetch): Promise<GatewayResult> {
  let response: Response;
  try {
    response = await fetchImpl(endpoint.url, {
      method: 'POST',
      headers: { MAXAUTH: endpoint.maxAuth, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(request),
      // A redirect would resend the login header to another address.
      redirect: 'error',
      signal: AbortSignal.timeout(endpoint.timeoutMs),
    });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    return timedOut
      ? failure('TIMEOUT', `Maximo did not answer within ${Math.round(endpoint.timeoutMs / 1000)} s`, true)
      : failure('NETWORK', `Could not reach Maximo: ${describeError(error, endpoint)}`, true);
  }
  if (response.status === 401 || response.status === 403) return failure(`HTTP_${response.status}`, 'Maximo refused the FleetOps login', false);
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    // The script's own refusal keeps its code and reason whatever the HTTP status.
    const refusal = errorSchema.safeParse(body);
    return refusal.success ? readBody(body, request) : failure(`HTTP_${response.status}`, `Maximo answered HTTP ${response.status}`, true);
  }
  return readBody(body, request);
}

const round2 = (value: number): number => Math.round(value * 100) / 100;

/** Mock mode: answers like Maximo without calling it (numbers start with MOCK). */
export function mockSend(request: MxInvoiceRequest, sequence: number): GatewayResult {
  const preTax = round2(request.lines.reduce((sum, line) => sum + line.amount, 0));
  const gst = round2(preTax * 0.09);
  const number = String(sequence).padStart(8, '0').slice(-8);
  return {
    ok: true,
    data: {
      created: true, salesOrder: `MOCKSO${number.slice(-7)}`, agreement: null, invoice: `MOCK${number}`, invoiceStatus: 'REVIEWED',
      preTax, gstPercent: 9, gst, total: round2(preTax + gst), amountMatches: true,
    },
  };
}
