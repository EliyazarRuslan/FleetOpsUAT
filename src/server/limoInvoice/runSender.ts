// Background sender (cron `limousine_mx_invoice`): sends queued Limousine /
// Chauffeur invoices to Maximo ONE AT A TIME — Maximo's invoice numbering has
// no lock, so two calls at once can collide on a number. Never throws.
//
// A transient failure (network, timeout, Maximo busy) is retried with a growing
// wait; a refusal that needs a person (unknown customer, bad request…) or the
// last failed attempt marks the invoice FAILED for the user to fix and retry.
// A repeat after a timeout is safe: the Maximo script returns the invoice it
// already created for the reference.
import { z } from 'zod';
import { getPool } from '@/lib/db';
import { MX_SETTLE_SECONDS, type MxInvoiceRequest } from '@/lib/limoInvoice/types';
import { limoInvoiceEndpoint, limoInvoiceMode, type LimoInvoiceEndpoint } from './config';
import { mockSend, sendToMaximo, type GatewayResult } from './gateway';
import { hasLimoInvoiceSchema } from './schema';
import { claimNext, markFailed, markRetry, markSent, type ClaimedInvoice } from './store';

export const MAX_ATTEMPTS = 5;
export const MAX_PER_TICK = 5;
/** Wait before attempt n+1, by attempts made so far: 1 min, 5 min, 15 min, 1 h. */
export const RETRY_DELAYS_SECONDS = [60, 300, 900, 3600] as const;
/** After a failure that may have left Maximo still working on the call, wait at
 *  least this long: the script only answers a repeat with the same invoice once
 *  the first run has finished. */
export const UNSETTLED_MIN_DELAY_SECONDS = MX_SETTLE_SECONDS;
const UNSETTLED_CODES: ReadonlySet<string> = new Set(['TIMEOUT', 'NETWORK', 'BAD_RESPONSE']);
/** Added to the call timeout so a lease always outlasts the attempt it covers. */
const LEASE_MARGIN_SECONDS = 120;
const MOCK_LEASE_SECONDS = 60;

export interface SenderResult {
  skipped: 'off' | 'no-schema' | 'not-configured' | 'busy' | null;
  sent: number;
  retried: number;
  failed: number;
}

const requestSchema = z.object({
  externalRef: z.string().min(1),
  customer: z.string().min(1),
  costCentre: z.string().min(1),
  description: z.string().min(1),
  lines: z.array(z.object({ type: z.string().min(1), description: z.string().min(1), amount: z.number() })).min(1),
});

function parseRequest(claimed: ClaimedInvoice): MxInvoiceRequest | null {
  try {
    const parsed = requestSchema.safeParse(JSON.parse(claimed.request_json));
    return parsed.success && parsed.data.externalRef === claimed.external_ref ? (parsed.data as MxInvoiceRequest) : null;
  } catch {
    return null;
  }
}

export function retryDelaySeconds(attempts: number, code = ''): number {
  const delay = RETRY_DELAYS_SECONDS[Math.min(Math.max(attempts, 1), RETRY_DELAYS_SECONDS.length) - 1];
  return UNSETTLED_CODES.has(code) || code.startsWith('HTTP_') ? Math.max(delay, UNSETTLED_MIN_DELAY_SECONDS) : delay;
}

type Send = (request: MxInvoiceRequest, claimed: ClaimedInvoice) => Promise<GatewayResult>;

const done = (skipped: SenderResult['skipped']): SenderResult => ({ skipped, sent: 0, retried: 0, failed: 0 });

async function sendOne(pool: Awaited<ReturnType<typeof getPool>>, claimed: ClaimedInvoice, send: Send, mode: 'mock' | 'live'): Promise<'sent' | 'retried' | 'failed'> {
  const request = parseRequest(claimed);
  if (!request) {
    await markFailed(pool, claimed.id, 'BAD_SNAPSHOT', 'The saved request could not be read — retry to rebuild it from the job.');
    return 'failed';
  }
  const result = await send(request, claimed);
  if (result.ok) {
    // Logged before the write: if the write fails, the numbers Maximo issued are still on record.
    console.log(`[limo-mx-invoice] ${claimed.external_ref} → ${result.data.invoice} / ${result.data.salesOrder} (${result.data.created ? 'created' : 'already in Maximo'})`);
    const stored = await markSent(pool, claimed.id, result.data, mode);
    if (!stored) {
      console.error(`[limo-mx-invoice] ${claimed.external_ref}: Maximo issued ${result.data.invoice} (${result.data.salesOrder}) but its FleetOps row ${claimed.id} was no longer queued — the numbers were NOT stored`);
      return 'failed';
    }
    return 'sent';
  }
  if (result.retryable && claimed.attempts < MAX_ATTEMPTS) {
    await markRetry(pool, claimed.id, result.code, result.message, retryDelaySeconds(claimed.attempts, result.code));
    return 'retried';
  }
  await markFailed(pool, claimed.id, result.code, result.message);
  console.error(`[limo-mx-invoice] ${claimed.external_ref} failed: ${result.code} — ${result.message}`);
  return 'failed';
}

let running = false;

function gatewayOf(mode: 'mock' | 'live'): { send: Send; leaseSeconds: number } | null {
  if (mode === 'mock') return { send: async (request, claimed) => mockSend(request, Number(claimed.id)), leaseSeconds: MOCK_LEASE_SECONDS };
  const configured = limoInvoiceEndpoint();
  if (configured.endpoint === null) {
    console.error(`[limo-mx-invoice] live mode is not configured: ${configured.reason}`);
    return null;
  }
  const endpoint: LimoInvoiceEndpoint = configured.endpoint;
  return { send: (request) => sendToMaximo(request, endpoint), leaseSeconds: Math.ceil(endpoint.timeoutMs / 1000) + LEASE_MARGIN_SECONDS };
}

export async function runLimoInvoiceSender(): Promise<SenderResult> {
  const mode = limoInvoiceMode();
  if (mode === 'off') return done('off');
  // One tick at a time in this process: sends must not overlap.
  if (running) return done('busy');
  running = true;
  try {
    const pool = await getPool();
    if (!(await hasLimoInvoiceSchema(pool))) return done('no-schema');
    const gateway = gatewayOf(mode);
    if (!gateway) return done('not-configured');

    let result = done(null);
    for (let i = 0; i < MAX_PER_TICK; i += 1) {
      const claimed = await claimNext(pool, gateway.leaseSeconds, mode);
      if (!claimed) break;
      const outcome = await sendOne(pool, claimed, gateway.send, mode);
      result = { ...result, sent: result.sent + (outcome === 'sent' ? 1 : 0), retried: result.retried + (outcome === 'retried' ? 1 : 0), failed: result.failed + (outcome === 'failed' ? 1 : 0) };
    }
    return result;
  } catch (error) {
    console.error('[limo-mx-invoice] sender failed:', error);
    return done(null);
  } finally {
    running = false;
  }
}
